/**
 * Race sound, synthesised live with Web Audio: no audio files.
 * - Engine: a V6 turbo-hybrid voice. Firing frequency = rpm / 20 (6 cylinders, 4-stroke).
 *   Built additively from smooth harmonics of the half-order (the V6 "growl" under the wail),
 *   two slightly detuned copies for width, a gentle saturation, a soft low-pass that opens with
 *   throttle, an exhaust roar of filtered noise and a faint turbo whistle. No square or saw
 *   waves: those are what made v1 sound buzzy and harsh.
 * - Gear shifts: a short torque cut and a pop.
 * - Tyre squeal: band-passed noise when the car is sliding or locking up.
 * - The nearest rival: a second, quieter engine voice that swells as it gets close.
 * - Crowd: a low wash of filtered noise. Start lights: a short tone per light.
 * Browsers only allow audio after a click or key press, so the context starts on demand.
 */

const KEY = 'undercut.sound';
/** Overall level: lower than v1, which was tiring after a few laps. */
const MASTER = 0.45;

export function loadSoundOn(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function saveSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* ignore */
  }
}

export interface AudioFrame {
  rpm: number;
  throttle: number;
  gear: number;
  /** Lateral and longitudinal grip use, 0..1+ (1 = at the limit). */
  slide: number;
  lockup: number;
  /** Nearest rival: its rpm and distance in metres (Infinity if none). */
  rivalRpm: number;
  rivalDistance: number;
  lightsOn: number;
  /** 0 when the car is on the grid with the engine idling. */
  speed: number;
}

function noiseBuffer(ctx: AudioContext, seconds = 2) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const d = buf.getChannelData(0);
  // Pinkish noise (Paul Kellet's economy filter): softer than white, closer to wind and crowd.
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return buf;
}

function clipCurve(amount: number) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

/**
 * Harmonic recipe, indexed in half-orders of the firing frequency (k = 2 is the firing note).
 * Strong firing note and its octave, small half-orders for the V6 character, fast roll-off on top.
 */
const ENGINE_HARMONICS: Record<number, number> = {
  1: 0.2, 2: 1, 3: 0.16, 4: 0.46, 5: 0.07, 6: 0.22, 8: 0.11, 10: 0.05, 12: 0.025, 14: 0.012,
};

function engineWave(ctx: AudioContext) {
  const n = 16;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (const [k, a] of Object.entries(ENGINE_HARMONICS)) imag[Number(k)] = a;
  return ctx.createPeriodicWave(real, imag);
}

/** One engine: smooth additive tone, exhaust roar and turbo whistle, filtered by throttle. */
class EngineVoice {
  readonly out: GainNode;
  private tones: { osc: OscillatorNode; detune: number }[] = [];
  private filter: BiquadFilterNode;
  private roar: GainNode;
  private roarBand: BiquadFilterNode;
  private turbo: OscillatorNode;
  private turboGain: GainNode;

  constructor(private ctx: AudioContext, level: number, noise: AudioBuffer) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;

    const mix = ctx.createGain();
    mix.gain.value = level * 0.55;
    const wave = engineWave(ctx);
    for (const [detune, pan] of [[-6, -0.15], [6, 0.15]] as const) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.detune.value = detune;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      osc.connect(p).connect(mix);
      osc.start();
      this.tones.push({ osc, detune });
    }

    const shaper = ctx.createWaveShaper();
    shaper.curve = clipCurve(1.15); // barely there: warmth, not fuzz
    shaper.oversample = '2x';
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 55;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 0.6; // no resonant peak: that whistle was part of the harshness
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 4500;
    shelf.gain.value = -9;
    mix.connect(shaper).connect(hp).connect(this.filter).connect(shelf).connect(this.out);

    // Exhaust roar: pink noise in a band that follows the firing note.
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    this.roarBand = ctx.createBiquadFilter();
    this.roarBand.type = 'bandpass';
    this.roarBand.Q.value = 1.4;
    this.roar = ctx.createGain();
    this.roar.gain.value = 0;
    src.connect(this.roarBand).connect(this.roar).connect(this.out);
    src.start(0, Math.random());

    // Turbo whistle: a quiet sine well above the engine note.
    this.turbo = ctx.createOscillator();
    this.turbo.type = 'sine';
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turbo.connect(this.turboGain).connect(this.out);
    this.turbo.start();
  }

  set(rpm: number, load: number, level: number, t: number) {
    const f = Math.max(30, rpm / 20); // firing frequency
    const half = f / 2; // the wave's fundamental is the half-order
    for (const { osc } of this.tones) osc.frequency.setTargetAtTime(half, t, 0.02);
    this.filter.frequency.setTargetAtTime(Math.min(9000, 900 + f * (1.6 + load * 3.2)), t, 0.05);
    this.roarBand.frequency.setTargetAtTime(f * 2, t, 0.05);
    this.roar.gain.setTargetAtTime(0.02 + load * 0.07, t, 0.06);
    this.turbo.frequency.setTargetAtTime(2200 + rpm * 0.22, t, 0.25); // spools slower than the engine
    this.turboGain.gain.setTargetAtTime(load * 0.012, t, 0.3);
    this.out.gain.setTargetAtTime(level, t, 0.05);
  }

  dispose() {
    for (const { osc } of this.tones) osc.stop();
    this.turbo.stop();
    this.out.disconnect();
  }
}

export class RaceAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** After the master fader: radio sounds go here so ducking the car doesn't bury them. */
  private bus: AudioNode | null = null;
  private hiss: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private engine: EngineVoice | null = null;
  private rival: EngineVoice | null = null;
  private squeal: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastGear = 0;
  private lastLights = 0;
  private on = false;

  get enabled() {
    return this.on;
  }

  /** Must be called from a click or key handler the first time (browser autoplay rules). */
  async setEnabled(on: boolean) {
    this.on = on;
    if (on && !this.ctx) this.build();
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    if (on) {
      await this.ctx.resume();
      this.master.gain.setTargetAtTime(MASTER, t, 0.1);
    } else {
      this.master.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  private build() {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.noise = noiseBuffer(ctx);
    const master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    this.master = master;
    this.bus = comp;

    this.engine = new EngineVoice(ctx, 0.5, this.noise);
    this.engine.out.connect(master);
    this.rival = new EngineVoice(ctx, 0.3, this.noise);
    const rivalPan = ctx.createStereoPanner();
    rivalPan.pan.value = 0.25;
    this.rival.out.connect(rivalPan).connect(master);

    // Tyre squeal: noise through a narrow band around 1.9 kHz with a slow wobble.
    const sq = ctx.createBufferSource();
    sq.buffer = this.noise;
    sq.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 9;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 7;
    const wobbleDepth = ctx.createGain();
    wobbleDepth.gain.value = 220;
    wobble.connect(wobbleDepth).connect(band.frequency);
    wobble.start();
    this.squeal = ctx.createGain();
    this.squeal.gain.value = 0;
    sq.connect(band).connect(this.squeal).connect(master);
    sq.start();

    // Crowd: low, wide wash of noise.
    const crowd = ctx.createBufferSource();
    crowd.buffer = this.noise;
    crowd.loop = true;
    crowd.playbackRate.value = 0.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const crowdGain = ctx.createGain();
    crowdGain.gain.value = 0.05;
    crowd.connect(lp).connect(crowdGain).connect(master);
    crowd.start();
  }

  update(a: AudioFrame) {
    const ctx = this.ctx;
    if (!ctx || !this.on || !this.engine || !this.rival || !this.squeal) return;
    const t = ctx.currentTime;

    // While the lights come on the driver holds revs, as on a real grid.
    let rpm = a.rpm;
    let load = a.throttle;
    if (a.lightsOn > 0 && a.speed < 1) {
      rpm = 9500 + Math.sin(t * 9) * 400;
      load = 0.6;
    }
    this.engine.set(rpm, load, 0.4 + load * 0.6, t);

    if (a.gear !== this.lastGear && this.lastGear !== 0) this.shift(a.gear > this.lastGear, t);
    this.lastGear = a.gear;

    if (a.lightsOn > this.lastLights) this.beep(t);
    this.lastLights = a.lightsOn;

    const near = Number.isFinite(a.rivalDistance) ? Math.max(0, 1 - a.rivalDistance / 60) : 0;
    this.rival.set(a.rivalRpm, 0.8, near * near * 0.9, t);

    const sq = Math.min(1, Math.max(0, (a.slide - 0.9) * 4) + Math.max(0, a.lockup) * 0.8) * Math.min(1, a.speed / 15);
    this.squeal.gain.setTargetAtTime(sq * 0.22, t, 0.05);
  }

  /** Upshift: a 40 ms torque cut and a pop from the exhaust. */
  private shift(up: boolean, t: number) {
    const ctx = this.ctx!;
    const g = this.engine!.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(g.value * (up ? 0.25 : 0.5), t + 0.012);
    g.linearRampToValueAtTime(g.value, t + 0.06);
    const pop = ctx.createBufferSource();
    pop.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = up ? 320 : 220;
    f.Q.value = 1.6;
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(up ? 0.5 : 0.35, t);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    pop.connect(f).connect(pg).connect(this.master!);
    pop.start(t, Math.random());
    pop.stop(t + 0.1);
  }

  private beep(t: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 880;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  /** Team radio: a squelch burst and pip when the channel opens, a softer click when it closes. */
  radioSquelch(open: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.on || !this.master || !this.noise) return;
    const t = ctx.currentTime;
    const burst = ctx.createBufferSource();
    burst.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2600;
    band.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(open ? 0.35 : 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (open ? 0.12 : 0.07));
    burst.connect(band).connect(g).connect(this.master);
    burst.start(t, Math.random());
    burst.stop(t + 0.15);
    this.radioHiss(open, t);
    if (open) {
      const pip = ctx.createOscillator();
      pip.frequency.value = 1400;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0, t + 0.06);
      pg.gain.linearRampToValueAtTime(0.12, t + 0.07);
      pg.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      pip.connect(pg).connect(this.master);
      pip.start(t + 0.06);
      pip.stop(t + 0.18);
    }
  }

  /** A faint band-limited hiss with a slow flutter while the channel is open: it sounds like radio. */
  private radioHiss(open: boolean, t: number) {
    const ctx = this.ctx!;
    if (this.hiss) {
      const old = this.hiss;
      old.gain.gain.setTargetAtTime(0, t, 0.04);
      old.src.stop(t + 0.3);
      this.hiss = null;
    }
    if (!open || !this.bus || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.028, t + 0.08);
    const flutter = ctx.createOscillator();
    flutter.frequency.value = 0.7 + Math.random() * 0.6;
    const depth = ctx.createGain();
    depth.gain.value = 0.008;
    flutter.connect(depth).connect(gain.gain);
    flutter.start(t);
    src.connect(band).connect(gain).connect(this.bus);
    src.start(t, Math.random());
    src.onended = () => flutter.stop();
    this.hiss = { src, gain };
  }

  /** Lower the car's sound while the engineer speaks. */
  duck(on: boolean) {
    if (!this.ctx || !this.master || !this.on) return;
    this.master.gain.setTargetAtTime(on ? MASTER * 0.4 : MASTER, this.ctx.currentTime, on ? 0.05 : 0.3);
  }

  dispose() {
    this.engine?.dispose();
    this.rival?.dispose();
    void this.ctx?.close();
    this.ctx = null;
  }
}

/**
 * Race sound, synthesised live with Web Audio: no audio files.
 * - Engine: a V6 turbo-hybrid voice. Firing frequency = rpm / 20 (6 cylinders, 4-stroke),
 *   built from a few detuned oscillators through a soft clipper and a throttle-driven filter.
 * - Gear shifts: a short torque cut and a pop.
 * - Tyre squeal: band-passed noise when the car is sliding or locking up.
 * - The nearest rival: a second, quieter engine voice that swells as it gets close.
 * - Crowd: a low wash of filtered noise. Start lights: a short tone per light.
 * Browsers only allow audio after a click or key press, so the context starts on demand.
 */

const KEY = 'undercut.sound';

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

/** One engine: oscillators at the firing frequency and its neighbours, clipped and filtered. */
class EngineVoice {
  readonly out: GainNode;
  private oscs: { osc: OscillatorNode; ratio: number }[] = [];
  private filter: BiquadFilterNode;

  constructor(private ctx: AudioContext, level: number) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 2.5;
    const shaper = ctx.createWaveShaper();
    shaper.curve = clipCurve(2.2);
    shaper.oversample = '2x';
    const mix = ctx.createGain();
    mix.gain.value = level;
    const parts: [OscillatorType, number, number, number][] = [
      ['sawtooth', 1, 0.5, 0],
      ['sawtooth', 1, 0.35, 7],
      ['square', 0.5, 0.3, 0],
      ['triangle', 2, 0.25, -5],
      ['sawtooth', 3, 0.08, 3],
    ];
    for (const [type, ratio, g, detune] of parts) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.value = g;
      osc.connect(gain).connect(mix);
      osc.start();
      this.oscs.push({ osc, ratio });
    }
    mix.connect(shaper).connect(this.filter).connect(this.out);
  }

  set(rpm: number, load: number, level: number, t: number) {
    const f = Math.max(30, rpm / 20);
    for (const { osc, ratio } of this.oscs) osc.frequency.setTargetAtTime(f * ratio, t, 0.015);
    this.filter.frequency.setTargetAtTime(500 + f * (2 + load * 5), t, 0.03);
    this.out.gain.setTargetAtTime(level, t, 0.04);
  }

  dispose() {
    for (const { osc } of this.oscs) osc.stop();
    this.out.disconnect();
  }
}

export class RaceAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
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
      this.master.gain.setTargetAtTime(0.55, t, 0.1);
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

    this.engine = new EngineVoice(ctx, 0.5);
    this.engine.out.connect(master);
    this.rival = new EngineVoice(ctx, 0.35);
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
    this.engine.set(rpm, load, 0.35 + load * 0.65, t);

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
    f.frequency.value = up ? 380 : 260;
    f.Q.value = 1.2;
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(up ? 0.9 : 0.6, t);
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

  /** Lower the car's sound while the engineer speaks. */
  duck(on: boolean) {
    if (!this.ctx || !this.master || !this.on) return;
    this.master.gain.setTargetAtTime(on ? 0.22 : 0.55, this.ctx.currentTime, on ? 0.05 : 0.3);
  }

  dispose() {
    this.engine?.dispose();
    this.rival?.dispose();
    void this.ctx?.close();
    this.ctx = null;
  }
}

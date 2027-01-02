import { speedOf } from '@undercut/sim';
import { timed } from '@/lib/perf/spans';
import { coachingDue } from '@/lib/coach/corners';
import { basicLine } from '@/lib/tactical/basicEngineer';
import { RadioGate, type RadioMessage } from '@/lib/tactical/radioGate';
import { TriggerEngine, type TacticalEvent } from '@/lib/tactical/triggers';
import type { TacticalView } from '@/lib/tactical/view';
import { SENSOR_RANGE_M } from '@/lib/vision/sensors';
import { sensorIncidents, sensorView } from '@/lib/vision/sensorView';
import { planSpeech, rankVoice } from './voice';
import type { RaceAudio } from './audio';
import type { DriveSession } from './session';

/** Mirrors the route's stream events (kept here so the browser never imports lib/agents). */
interface Thought {
  agent: 'engineer' | 'strategist' | 'tyreEnergy' | 'rivalAnalyst' | 'drivingCoach';
  text: string;
  source: string;
  ms: number;
}
type StreamEvent =
  | { type: 'thought'; thought: Thought }
  | { type: 'radio'; radio: { text: string; priority: RadioMessage['priority']; key: string; source: 'agent' | 'basic'; box: 'soft' | 'medium' | 'hard' | null } }
  | { type: 'done'; mode: 'agents' | 'basic'; reason?: 'no-keys' | 'session' | 'daily'; remaining: number; ms: number };

export interface RadioSnapshot {
  /** The message on air (or just finished), and how much of it has been spoken. */
  current: (RadioMessage & { shownChars: number }) | null;
  speaking: boolean;
  /** The crew's latest conclusions, newest first. */
  thoughts: Thought[];
  /** Requests waiting on the crew. */
  thinking: number;
  mode: 'agents' | 'basic' | 'starting';
  reason: 'no-keys' | 'session' | 'daily' | null;
  voice: boolean;
  /** A box call the player can accept with B. */
  boxCall: 'soft' | 'medium' | 'hard' | null;
}

const TICK_MS = 500;
/** Events the basic engineer handles locally: never worth a model call. */
const LOCAL: ReadonlySet<TacticalEvent['type']> = new Set(['start', 'pitIn', 'gainedPlace', 'lostPlace', 'trackLimits']);
const MAX_IN_FLIGHT = 2;
/** How long to wait for the crew before the basic engineer speaks instead (ms). */
const WAIT_MS = { urgent: 2500, normal: 9000, info: 4000 } as const;

export function sessionId(): string {
  try {
    const saved = sessionStorage.getItem('undercut.session');
    if (saved) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem('undercut.session', id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/**
 * The driver's radio. Runs the tactical layer at 2 Hz, sends events worth discussing to the
 * pit crew (/api/radio, streamed), falls back to the basic engineer, and reads messages out
 * through the Radio Gate with a squelch and the engine ducked.
 */
export class RadioController {
  private readonly triggers = new TriggerEngine();
  /** Oracle trigger engine run alongside sensor mode, to score how often the two agree. */
  private readonly shadow = new TriggerEngine();
  private readonly gate = new RadioGate();
  private readonly id = sessionId();
  private timer: ReturnType<typeof setInterval> | null = null;
  private speakTimer: ReturnType<typeof setInterval> | null = null;
  private audio: RaceAudio | null = null;
  private resolved = new Set<string>();
  private inFlight = 0;
  private aborts = new Set<AbortController>();
  private listeners = new Set<() => void>();
  private state: RadioSnapshot = { current: null, speaking: false, thoughts: [], thinking: 0, mode: 'starting', reason: null, voice: false, boxCall: null };
  private clearAt = 0;

  constructor(private readonly session: DriveSession) {}

  start() {
    this.timer = setInterval(() => timed('radio', () => this.tick()), TICK_MS);
    this.speakTimer = setInterval(() => this.pump(), 200);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.speakTimer) clearInterval(this.speakTimer);
    this.aborts.forEach((a) => a.abort());
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  /** The race audio, for the squelch and ducking; voice follows the sound toggle. */
  setAudio(audio: RaceAudio | null, voice: boolean) {
    this.audio = audio;
    if (!voice && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.set({ voice });
  }

  private now() {
    return this.session.race.time;
  }

  private tick() {
    const s = this.session;
    const incidents = s.drainIncidents();
    if (s.phase === 'ready' || s.phase === 'lights') return;
    if (s.phase === 'finished' && !incidents.some((i) => i.type === 'finish')) return;
    const oracle = s.tacticalView();
    const p = s.perception;
    let view = oracle;
    let events: TacticalEvent[];
    if (p && p.snapshot.status === 'ready') {
      // Sensor mode: the crew sees the race through the cameras (lib/vision/sensorView.ts).
      const fresh = p.drainExcursions();
      const speed = Math.max(15, speedOf(s.car.state));
      const sensed = sensorView(oracle, p.snapshot, SENSOR_RANGE_M / speed);
      const sensedIncidents = sensorIncidents(incidents, fresh, p.snapshot.excursions, s.cornerNow());
      const cameras = s.crewSees === 'cameras';
      // The active engine feeds the radio; the other runs alongside, for the agreement score.
      const oracleEvents = cameras ? this.shadow.update(oracle, incidents, this.now()) : this.triggers.update(oracle, incidents, this.now());
      const sensorEvents = cameras ? this.triggers.update(sensed, sensedIncidents, this.now()) : this.shadow.update(sensed, sensedIncidents, this.now());
      s.sensorScore.update(oracle, sensed, oracleEvents, sensorEvents, this.now());
      view = cameras ? sensed : oracle;
      events = cameras ? sensorEvents : oracleEvents;
    } else {
      events = this.triggers.update(oracle, incidents, this.now());
    }
    for (const e of events) this.handle(e, view);
    if (this.state.boxCall && (s.car.pit || s.pitClosed)) this.set({ boxCall: null });
  }

  private handle(e: TacticalEvent, v: TacticalView) {
    const f = this.triggers.features!;
    const fallback = () => {
      if (this.resolved.has(e.key)) return;
      this.resolved.add(e.key);
      const line = basicLine(e, v, f);
      if (line) this.offer({ id: `${e.key}-basic`, text: line.text, priority: line.priority, key: e.key, createdAt: this.now(), source: 'basic' });
    };
    const routineLap = e.type === 'lap' && Number(e.detail.lap) % 2 === 1 && !f.pitWindowOpen && !f.cliffSoon && !coachingDue(v);
    const ask = this.state.mode !== 'basic' && !LOCAL.has(e.type) && !routineLap && (this.inFlight < MAX_IN_FLIGHT || e.priority === 'urgent' || e.type === 'driverQuery');
    if (!ask) {
      fallback();
      return;
    }
    const wait = setTimeout(fallback, WAIT_MS[e.priority]);
    void this.askCrew(e, v)
      .then((spoke) => {
        if (!spoke && !this.resolved.has(e.key)) {
          // The crew chose silence: nothing to say. Only urgent events still get a line.
          if (e.priority === 'urgent' || e.type === 'driverQuery') fallback();
          else this.resolved.add(e.key);
        }
      })
      .catch(fallback)
      .finally(() => clearTimeout(wait));
  }

  /** Stream the crew's answer. Resolves true if a radio message arrived. */
  private async askCrew(e: TacticalEvent, view: TacticalView): Promise<boolean> {
    const abort = new AbortController();
    this.aborts.add(abort);
    this.inFlight++;
    this.set({ thinking: this.inFlight });
    let spoke = false;
    try {
      const res = await fetch('/api/radio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: this.id, event: e, view }),
        signal: abort.signal,
      });
      if (!res.ok || !res.body) throw new Error(`radio ${res.status}`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let cut: number;
        while ((cut = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          const data = frame.split('\n').find((l) => l.startsWith('data: '));
          if (!data) continue;
          const msg = JSON.parse(data.slice(6)) as StreamEvent;
          if (msg.type === 'thought') {
            this.set({ thoughts: [msg.thought, ...this.state.thoughts].slice(0, 4) });
          } else if (msg.type === 'radio') {
            spoke = true;
            if (!this.resolved.has(e.key)) {
              this.resolved.add(e.key);
              const r = msg.radio;
              this.offer({ id: `${e.key}-crew`, text: r.text, priority: r.priority, key: r.key, createdAt: this.now(), source: r.source });
              if (r.box) {
                this.session.suggestBox(r.box);
                this.set({ boxCall: r.box });
              }
            }
          } else if (msg.type === 'done') {
            this.set({ mode: msg.mode, reason: msg.reason ?? null });
          }
        }
      }
      return spoke;
    } finally {
      this.aborts.delete(abort);
      this.inFlight--;
      this.set({ thinking: this.inFlight });
    }
  }

  private offer(m: RadioMessage) {
    this.gate.offer(m, this.session.car.timing.lap);
  }

  /** Put the next message on air when the channel is free. */
  private pump() {
    const t = performance.now();
    if (!this.state.speaking && this.state.current && t > this.clearAt) this.set({ current: null });
    if (this.state.speaking) return;
    const m = this.gate.next(this.now(), this.session.car.timing.lap);
    if (m) this.speak(m);
  }

  private speak(msg: RadioMessage) {
    // Plan the delivery first: it may ease in with an opener, and the subtitles show what is said.
    const plan = planSpeech(msg.text, msg.priority);
    const m: RadioMessage = { ...msg, text: plan.text };
    this.set({ current: { ...m, shownChars: 0 }, speaking: true });
    const done = () => {
      this.audio?.radioSquelch(false);
      this.audio?.duck(false);
      this.clearAt = performance.now() + 2500;
      this.set({ speaking: false, current: this.state.current ? { ...this.state.current, shownChars: m.text.length } : null });
    };
    // Subtitles type out at speaking pace even without a voice.
    const perChar = 1000 / 15;
    const started = performance.now();
    const typer = setInterval(() => {
      const cur = this.state.current;
      if (!cur || cur.id !== m.id || cur.shownChars >= m.text.length) return clearInterval(typer);
      this.set({ current: { ...cur, shownChars: Math.min(m.text.length, Math.floor((performance.now() - started) / perChar)) } });
    }, 60);

    if (this.state.voice && typeof speechSynthesis !== 'undefined') {
      this.audio?.radioSquelch(true);
      this.audio?.duck(true);
      const voice = pickVoice();
      let finished = false;
      const end = () => {
        if (finished) return;
        finished = true;
        clearInterval(typer);
        done();
      };
      // Phrase by phrase, each with its own pitch, pace and breath after it.
      const sayPart = (i: number) => {
        if (finished) return;
        const part = plan.parts[i];
        if (!part) return end();
        const u = new SpeechSynthesisUtterance(part.text);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        }
        u.rate = part.rate;
        u.pitch = part.pitch;
        u.volume = part.volume;
        u.onend = () => (part.pauseMs ? setTimeout(() => sayPart(i + 1), part.pauseMs) : sayPart(i + 1));
        u.onerror = end;
        speechSynthesis.speak(u);
      };
      const pauses = plan.parts.reduce((a, p) => a + p.pauseMs, 0);
      setTimeout(end, 2000 + pauses + m.text.length * 120); // some browsers never fire onend
      setTimeout(() => sayPart(0), 140); // after the squelch pip
    } else {
      setTimeout(() => {
        clearInterval(typer);
        done();
      }, 900 + m.text.length * perChar);
    }
  }

  private set(patch: Partial<RadioSnapshot>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = () => this.state;
}

let cachedVoice: SpeechSynthesisVoice | null = null;
if (typeof speechSynthesis !== 'undefined') {
  // Neural voices (Edge's "Online (Natural)") often arrive after the first list: pick again then.
  speechSynthesis.addEventListener?.('voiceschanged', () => (cachedVoice = null));
}

/** The most human-sounding English voice on this system (neural first, then British, then male). */
function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice) return cachedVoice;
  const ranked = speechSynthesis
    .getVoices()
    .map((v) => ({ v, score: rankVoice(v) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score);
  cachedVoice = ranked[0]?.v ?? null;
  return cachedVoice;
}

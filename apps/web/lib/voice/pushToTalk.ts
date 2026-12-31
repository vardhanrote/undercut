import type { DriverQuestion } from '@/lib/tactical/triggers';

export type VoiceResult = { text: string; q: DriverQuestion | null } | { error: 'no-mic' | 'no-keys' | 'quota' | 'failed' | 'too-short' };

/** Longest radio call; recording stops by itself after this. */
export const MAX_TALK_MS = 6000;
const MIN_TALK_MS = 400;

function mimeType(): string {
  for (const t of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']) if (MediaRecorder.isTypeSupported(t)) return t;
  return '';
}

/**
 * Browser side of push-to-talk: records the microphone while the key is held, then sends the clip
 * to /api/voice (Groq Whisper). The microphone is released after every call.
 */
export class PushToTalk {
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private started = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  static supported() {
    return typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  }

  get recording() {
    return this.rec !== null;
  }

  /** Start recording; `onAutoStop` fires if the key is still held after MAX_TALK_MS. */
  async start(onAutoStop: () => void): Promise<boolean> {
    if (this.rec) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    } catch {
      return false;
    }
    const type = mimeType();
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start();
    this.started = performance.now();
    this.timer = setTimeout(onAutoStop, MAX_TALK_MS);
    return true;
  }

  /** Stop recording and ask the server what was said. */
  async stop(sessionId: string): Promise<VoiceResult> {
    const rec = this.rec;
    if (!rec) return { error: 'no-mic' };
    if (this.timer) clearTimeout(this.timer);
    const long = performance.now() - this.started >= MIN_TALK_MS;
    const done = new Promise<void>((res) => (rec.onstop = () => res()));
    rec.stop();
    await done;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.rec = null;
    this.stream = null;
    if (!long) return { error: 'too-short' };
    const blob = new Blob(this.chunks, { type: (rec.mimeType || 'audio/webm').split(';')[0] });
    const form = new FormData();
    form.set('audio', blob, 'radio');
    form.set('sessionId', sessionId);
    try {
      const r = await fetch('/api/voice', { method: 'POST', body: form });
      if (r.status === 503) return { error: 'no-keys' };
      if (r.status === 429) return { error: 'quota' };
      if (!r.ok) return { error: 'failed' };
      const j = (await r.json()) as { text: string; q: DriverQuestion | null };
      return { text: j.text, q: j.q };
    } catch {
      return { error: 'failed' };
    }
  }
}

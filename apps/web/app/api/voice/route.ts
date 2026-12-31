import { spendBudget } from '@/lib/agents/budget';
import { questionFrom } from '@/lib/voice/intent';

export const maxDuration = 15;

const MODEL = process.env.UNDERCUT_WHISPER_MODEL ?? 'whisper-large-v3-turbo';
/** About 6 s of Opus; anything bigger is not a radio call. */
const MAX_BYTES = 400_000;
const TIMEOUT_MS = 5000;
/** Biases Whisper towards racing words (it otherwise hears "box" as "books"). */
const HINT = 'Team radio. Box, pit, tyres, softs, mediums, hards, gap, ahead, behind, braking, Turn 4.';

/**
 * Push-to-talk: POST a short recording (multipart: audio, sessionId); Groq Whisper transcribes
 * it and keyword rules turn the words into one of the crew questions. The audio is passed
 * straight through: never stored or logged.
 */
export async function POST(req: Request) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return Response.json({ error: 'no-keys' }, { status: 503 });
  const form = await req.formData().catch(() => null);
  const audio = form?.get('audio');
  const sessionId = String(form?.get('sessionId') ?? '');
  if (!(audio instanceof Blob) || !/^audio\//.test(audio.type) || audio.size < 1000 || audio.size > MAX_BYTES || sessionId.length < 8 || sessionId.length > 64) {
    return Response.json({ error: 'Invalid voice request' }, { status: 400 });
  }
  const ip = (req.headers.get('x-forwarded-for') ?? 'local').split(',')[0]!.trim();
  const budget = await spendBudget(sessionId, ip, false);
  if (!budget.ok) return Response.json({ error: 'quota', reason: budget.reason }, { status: 429 });

  const ext = audio.type.includes('mp4') ? 'm4a' : audio.type.includes('ogg') ? 'ogg' : audio.type.includes('wav') ? 'wav' : 'webm';
  const body = new FormData();
  body.set('file', audio, `radio.${ext}`);
  body.set('model', MODEL);
  body.set('language', 'en');
  body.set('temperature', '0');
  body.set('response_format', 'json');
  body.set('prompt', HINT);
  const t0 = Date.now();
  try {
    const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (r.status === 429) return Response.json({ error: 'quota', reason: 'daily' }, { status: 429 });
    if (!r.ok) return Response.json({ error: 'transcription failed' }, { status: 502 });
    const j = (await r.json()) as { text?: string };
    const text = (j.text ?? '').trim().slice(0, 200);
    return Response.json({ text, q: questionFrom(text), ms: Date.now() - t0 });
  } catch {
    return Response.json({ error: 'transcription timed out' }, { status: 504 });
  }
}

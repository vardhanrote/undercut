/**
 * Makes the race engineer sound like a person rather than a screen reader.
 *
 * The browser's speech engine only gives us rate, pitch and volume per utterance, so the line is
 * cut into phrases and each phrase gets its own delivery: a lift at the start, a falling close,
 * a punch on call words ("Box", "Push"), short breaths between sentences, and a calmer or more
 * urgent overall tone depending on the message's priority. Pure: no DOM, testable.
 */

export type Priority = 'urgent' | 'normal' | 'info';

export interface SpokenPart {
  text: string;
  rate: number;
  pitch: number;
  volume: number;
  /** Silence after this part, in ms. */
  pauseMs: number;
}

export interface SpeechPlan {
  /** The full line as spoken (and shown in the subtitles). */
  text: string;
  parts: SpokenPart[];
}

const BASE: Record<Priority, { rate: number; pitch: number; volume: number; sentencePause: number; commaPause: number }> = {
  urgent: { rate: 1.14, pitch: 1.04, volume: 1, sentencePause: 110, commaPause: 50 },
  normal: { rate: 1.05, pitch: 0.97, volume: 0.95, sentencePause: 230, commaPause: 90 },
  info: { rate: 0.99, pitch: 0.93, volume: 0.9, sentencePause: 300, commaPause: 120 },
};

/** Words an engineer leans on. */
const CALL_WORDS = /^(box|push|defend|attack|deploy|overtake|careful|now|go|stay out|hold|lift|good job|great job|nice|well done)\b/i;
const OPENERS = ['Okay,', 'Right,', 'Alright,'] as const;
const STARTS_CASUAL = /^(ok|okay|right|alright|so|good|great|nice|well|box|copy)\b/i;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * @param rand a 0..1 random source; pass a seeded one in tests.
 */
export function planSpeech(raw: string, priority: Priority, rand: () => number = Math.random): SpeechPlan {
  const base = BASE[priority];
  let text = raw.trim().replace(/\s+/g, ' ');

  // A casual opener now and then on calm lines, the way engineers ease into a message.
  if (priority !== 'urgent' && !STARTS_CASUAL.test(text) && !/^[A-Z]{3}\b/.test(text) && rand() < 0.3) {
    text = `${OPENERS[Math.floor(rand() * OPENERS.length)]} ${text[0]!.toLowerCase()}${text.slice(1)}`;
  }

  // Sentences, then phrases inside each sentence (split after commas, keeping the comma).
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean); // "0.5" has no space after the dot
  const phrases: { text: string; endOfSentence: boolean; question: boolean }[] = [];
  for (const s of sentences) {
    const bits = s.split(/(?<=,)\s+/).filter(Boolean);
    bits.forEach((b, i) => phrases.push({ text: b, endOfSentence: i === bits.length - 1, question: /\?$/.test(s) }));
  }

  const jitter = () => (rand() - 0.5) * 0.04; // ±2 %, so two lines never sound identical
  const parts = phrases.map((p, i): SpokenPart => {
    let rate = base.rate + jitter();
    let pitch = base.pitch + jitter();
    let volume = base.volume;
    const last = i === phrases.length - 1;

    if (i === 0 && phrases.length > 1) pitch += 0.04; // engaged opening
    if (CALL_WORDS.test(p.text)) {
      // A punch on the call word: higher, quicker, full volume.
      pitch += 0.07;
      rate += 0.05;
      volume = 1;
    }
    if (p.question) pitch += 0.08;
    else if (last) {
      // Falling close, slightly slower, like a person finishing a thought.
      pitch -= 0.05;
      rate -= 0.04;
    }
    return {
      text: p.text,
      rate: clamp(rate, 0.85, 1.3),
      pitch: clamp(pitch, 0.8, 1.2),
      volume: clamp(volume, 0, 1),
      pauseMs: last ? 0 : p.endOfSentence ? base.sentencePause : base.commaPause,
    };
  });

  return { text, parts };
}

/**
 * Ranks the system's voices: neural ("Natural", "Online", "Neural") voices sound far more human
 * than the old robotic ones, then British English, then a male voice for the engineer.
 */
export function rankVoice(v: { name: string; lang: string; localService?: boolean }): number {
  const name = v.name.toLowerCase();
  const lang = v.lang.replace('_', '-').toLowerCase();
  if (!lang.startsWith('en')) return -1;
  let score = 0;
  if (/natural|neural|online|premium|enhanced/.test(name)) score += 100;
  else if (/google/.test(name)) score += 50;
  if (lang.startsWith('en-gb')) score += 30;
  else if (/^en-(ie|au|nz)/.test(lang)) score += 15;
  if (/\bmale\b|ryan|thomas|daniel|george|arthur|oliver|william|liam|guy|eric/.test(name)) score += 10;
  if (/female|sonia|libby|maisie|hazel|susan|zira|natasha|aria|jenny/.test(name)) score -= 5;
  return score;
}

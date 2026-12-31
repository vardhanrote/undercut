'use client';

import { useEffect, useMemo, useState } from 'react';
import { ARTICLE_BY_ID } from '@undercut/data/sporting-code';
import { sessionId } from '@/lib/game/radio';
import type { DriveSession } from '@/lib/game/session';
import type { ReplayPlayer } from '@/lib/replay/player';
import { highlightAt, penaltySeconds, verdictLabel } from '@/lib/steward/reel';
import { ruleOn } from '@/lib/steward/rules';
import type { Incident, Ruling } from '@/lib/steward/types';

interface StewardReply {
  rulings: Ruling[];
  retrieval: 'embeddings' | 'keywords';
  found: Record<string, string[]>;
}

const TONE: Record<Ruling['verdict'], string> = {
  no_further_action: 'bg-carbon text-signal',
  warning: 'bg-yellow text-ink',
  time_5s: 'bg-red text-paper',
  time_10s: 'bg-red text-paper',
  drive_through: 'bg-red text-paper',
};

function title(i: Incident): string {
  const where = i.corner ?? 'the straight';
  if (i.kind === 'trackLimits') return `Lap ${i.lap}, ${where}: track limits, ${i.strike}${i.strike === 3 ? 'rd' : 'th'} time`;
  const other = i.front.code === 'YOU' ? i.rear.code : i.front.code;
  return `Lap ${i.lap}, ${where}: contact with ${other}`;
}

/** The stewards' rulings on the player's incidents: the rules' verdict at once, the Steward agent's when it arrives. */
export function Stewards({ session, incidents, player }: { session: DriveSession; incidents: Incident[]; player: ReplayPlayer | null }) {
  const provisional = useMemo(() => incidents.map((i) => ruleOn(i)), [incidents]);
  const [reply, setReply] = useState<StewardReply | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!incidents.length) return;
    const abort = new AbortController();
    fetch('/api/steward', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: sessionId(), track: session.track.data.name, incidents }),
      signal: abort.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: StewardReply | null) => j && setReply(j))
      .catch(() => {});
    return () => abort.abort();
  }, [session, incidents]);

  if (!incidents.length) return <p className="text-[15px]">No incidents involving you. Clean race.</p>;
  const rulings = reply?.rulings ?? provisional;
  const extra = penaltySeconds(rulings, 'YOU');

  return (
    <div className="flex flex-col gap-3">
      {extra > 0 && (
        <p className="font-timing text-base">
          <span className="font-semibold text-red">+{extra} s</span> added to your race time.
        </p>
      )}
      <ol className="flex flex-col gap-3">
        {incidents.map((i, k) => {
          const r = rulings.find((x) => x.incidentId === i.id) ?? provisional[k]!;
          const reel = player ? highlightAt(player.reel, i.timeS) : -1;
          return (
            <li key={i.id} className="border-l-2 border-graphite pl-3">
              <div className="flex items-start justify-between gap-2">
                <p className="font-timing text-sm font-semibold">{title(i)}</p>
                {reel >= 0 && player && (
                  <button type="button" onClick={() => player.jump(reel)} className="shrink-0 font-timing text-sm text-signal underline underline-offset-4 hover:text-red">
                    Watch it
                  </button>
                )}
              </div>
              <p className={`speed-cut mt-1 inline-block py-0.5 pl-2 pr-5 font-timing text-sm font-semibold ${TONE[r.verdict]}`}>{verdictLabel(r)}</p>
              <p className="mt-1 text-[15px] leading-snug">{r.reasoning}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {r.articles.map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-expanded={open === `${i.id}:${id}`}
                    onClick={() => setOpen(open === `${i.id}:${id}` ? null : `${i.id}:${id}`)}
                    className="bg-carbon px-1.5 py-0.5 font-timing text-xs text-signal hover:bg-graphite/40"
                  >
                    Art. {id} {ARTICLE_BY_ID.get(id)?.title}
                  </button>
                ))}
              </div>
              {r.articles.map((id) =>
                open === `${i.id}:${id}` ? (
                  <blockquote key={id} className="mt-1.5 border-l-2 border-red bg-carbon/60 px-2 py-1 text-sm leading-snug">
                    {ARTICLE_BY_ID.get(id)?.text}
                  </blockquote>
                ) : null,
              )}
              <p className="mt-1 font-timing text-xs text-smoke">
                {reply ? (r.source === 'rules' ? 'Ruled by the rule-based steward' : `Ruled by ${r.source.split(':')[0]}`) : 'Provisional: the steward is reviewing'}
                {reply && ` · code searched by ${reply.retrieval === 'embeddings' ? 'meaning (embeddings)' : 'keywords'}`}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

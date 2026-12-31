import { SETUP_FIELDS, SETUP_FIELD_IDS, type Setup, type SetupField } from '@undercut/sim';

export function formatSetting(field: SetupField, v: number): string {
  const u = SETUP_FIELDS[field].unit;
  if (u === '%') return `${Math.round(v * 100)}%`;
  if (u === 'psi') return v.toFixed(1);
  return String(v);
}

const UNIT: Record<string, string> = { clicks: '', '%': 'front', psi: 'psi' };

/**
 * The setup sheet: each setting on its range, with the base setup as a tick, the best setup
 * as the ink marker, and the setting on test as a red marker sliding towards its new value.
 */
export function SetupSheet({ base, best, testing }: { base: Setup; best: Setup; testing: { field: SetupField; to: number } | null }) {
  return (
    <dl className="grid grid-cols-[minmax(9rem,auto)_1fr_5.5rem] items-center gap-x-4 gap-y-2.5">
      {SETUP_FIELD_IDS.map((f) => {
        const spec = SETUP_FIELDS[f];
        const pos = (v: number) => `${((v - spec.min) / (spec.max - spec.min)) * 100}%`;
        const changed = Math.abs(best[f] - base[f]) > 1e-9;
        const onTest = testing?.field === f;
        return (
          <div key={f} className="contents">
            <dt className={`font-timing text-base leading-tight ${onTest ? 'text-red' : 'text-signal'}`}>{spec.label}</dt>
            <dd className="relative h-6" aria-hidden>
              <span className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-graphite" />
              <span className="absolute top-1/2 h-3 w-[2px] -translate-y-1/2 bg-smoke/60" style={{ left: pos(base[f]) }} title="Base setup" />
              <span
                className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-asphalt bg-signal transition-[left] duration-[var(--dur-reveal)] ease-[var(--ease-broadcast)]"
                style={{ left: pos(best[f]) }}
              />
              {onTest && (
                <span
                  className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full border-2 border-asphalt bg-red"
                  style={{ left: pos(testing.to) }}
                />
              )}
            </dd>
            <dd className="text-right font-mono text-sm tabular-nums">
              {onTest ? (
                <span className="text-red">
                  {formatSetting(f, best[f])}→{formatSetting(f, testing.to)}
                </span>
              ) : (
                <span className={changed ? 'font-semibold text-signal' : 'text-smoke'}>{formatSetting(f, best[f])}</span>
              )}
              <span className="ml-1 font-timing text-xs text-smoke">{UNIT[spec.unit]}</span>
              <span className="sr-only">
                {spec.label}: {formatSetting(f, best[f])}
                {changed ? `, base ${formatSetting(f, base[f])}` : ', unchanged'}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

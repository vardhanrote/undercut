'use client';

import type { Quality, TimeOfDay } from '@undercut/trackside';
import { QUALITY_SETTINGS, type QualitySetting } from '@/lib/game/quality';

const LABEL: Record<QualitySetting, string> = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' };
const TIME_LABEL: Record<TimeOfDay, string> = { day: 'Day', golden: 'Golden hour', night: 'Night' };

function Segmented<T extends string>({
  label,
  options,
  value,
  render,
  onChange,
}: {
  label: string;
  options: T[];
  value: T;
  render: (v: T) => string;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <span className="bg-asphalt/80 px-1.5 py-1 font-timing text-sm text-smoke backdrop-blur">{label}</span>
      <div className="flex bg-asphalt/80 p-0.5 backdrop-blur">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={(e) => {
              onChange(o);
              e.currentTarget.blur(); // keep Space free for DRS
            }}
            className={`px-2.5 py-1 font-timing text-sm transition-colors duration-150 ${o === value ? 'bg-red text-paper' : 'text-smoke hover:text-signal'}`}
          >
            {render(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Graphics preset and time-of-day switches, under the minimap. */
export function QualityPicker({
  setting,
  detected,
  onChange,
  time,
  onTimeChange,
}: {
  setting: QualitySetting;
  detected: Quality | null;
  onChange: (s: QualitySetting) => void;
  time: TimeOfDay;
  onTimeChange: (t: TimeOfDay) => void;
}) {
  return (
    <div className="absolute right-4 top-[224px] flex flex-col items-end gap-2 md:right-6 md:top-[250px]">
      <Segmented label="Time" options={['day', 'golden', 'night'] as TimeOfDay[]} value={time} render={(t) => TIME_LABEL[t]} onChange={onTimeChange} />
      <Segmented
        label="Graphics"
        options={QUALITY_SETTINGS}
        value={setting}
        render={(s) => (s === 'auto' && detected ? `Auto (${LABEL[detected]})` : LABEL[s])}
        onChange={onChange}
      />
    </div>
  );
}

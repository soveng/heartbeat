import { useState } from 'react';
import { buildActivityDays, countActorActivity, type ActivityDay } from '../lib/explorer';
import type { Dataset, Event } from '../types';

function dayLabel({ date, count, partial }: ActivityDay) {
  return `${date} · ${count === null ? 'coverage unknown' : `${count.toLocaleString()} observed`}${partial ? ' · partial day' : ''}`;
}

const heatLevels = [
  ['bg-panel', '0'],
  ['bg-emerald-900', '1–4'],
  ['bg-emerald-700', '5–19'],
  ['bg-emerald-400', '20+'],
] as const;
const unknownHeat = 'activity-unknown';

function heatClass(count: number | null) {
  if (count === null) return unknownHeat;
  const level = count === 0 ? 0 : count < 5 ? 1 : count < 20 ? 2 : 3;
  return heatLevels[level][0];
}

function ActorActivity({ events }: { events: Event[] }) {
  const [open, setOpen] = useState(false);
  const actors = open ? countActorActivity(events) : [];
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-bone">Activity by actor</summary>
      <p className="mt-1">
        Counts use recorded actor labels per source. Labels may refer to several people.
      </p>
      {actors.length > 0 ? (
        <table className="mt-2 w-full max-w-lg table-fixed text-left">
          <thead className="text-bone">
            <tr>
              <th scope="col" className="w-1/2">
                Actor label
              </th>
              <th scope="col">Source</th>
              <th scope="col" className="text-right">
                Events
              </th>
            </tr>
          </thead>
          <tbody>
            {actors.map(({ actor, source, count }) => (
              <tr key={`${source}:${actor}`} className="border-t border-rule">
                <td className="wrap-anywhere py-1 pr-2">
                  {actor.trim() ? actor : 'Unknown actor'}
                </td>
                <td>{source}</td>
                <td className="text-right tabular-nums">{count.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-1">No matching actor labels in the snapshot.</p>
      )}
    </details>
  );
}

export function ActivityExplorer({
  data,
  matchingEvents,
  selectedEvents,
  day,
  setDay,
}: {
  data: Dataset;
  matchingEvents: Event[];
  selectedEvents: Event[];
  day: string | null;
  setDay: (day: string | null) => void;
}) {
  const [open, setOpen] = useState(day !== null);
  const days = open ? buildActivityDays(data, matchingEvents) : [];
  const outsideWindow = day !== null && !days.some(({ date }) => date === day);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="min-w-0 flex-1"
    >
      <summary className="cursor-pointer py-1 text-bone">
        Activity explorer{day && <span className="text-muted"> · {day} UTC</span>}
      </summary>
      {open && (
        <section aria-labelledby="activity-by-day" className="mt-2 space-y-2">
          <h2 id="activity-by-day" className="text-bone">
            Observed events by UTC day
          </h2>
          <p>
            {data.coverage
              ? 'Counts reflect sampled event rows.'
              : 'Coverage unknown. Counts reflect recorded event rows.'}
          </p>
          <div aria-hidden="true" className="grid max-w-md grid-cols-14 gap-0.5">
            {days.map((entry) => (
              <span
                key={entry.date}
                title={dayLabel(entry)}
                className={`h-3 border ${heatClass(entry.count)} ${entry.partial ? 'border-dashed' : ''} ${entry.date === day ? 'border-bone outline outline-accent' : 'border-rule'}`}
              />
            ))}
          </div>
          <div aria-hidden="true" className="flex flex-wrap gap-x-3 gap-y-1">
            {heatLevels.map(([color, label]) => (
              <span key={label} className="inline-flex items-center gap-1">
                <span className={`size-3 border border-rule ${color}`} />
                {label}
              </span>
            ))}
            {!data.coverage && (
              <span className="inline-flex items-center gap-1">
                <span className={`size-3 border border-rule ${unknownHeat}`} />
                Unknown
              </span>
            )}
          </div>
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>UTC day</span>
            <select
              className="max-w-full rounded border border-rule bg-panel px-2 py-1 text-bone"
              value={day ?? ''}
              onChange={(event) => setDay(event.target.value || null)}
            >
              <option value="">All days</option>
              {outsideWindow && (
                <option value={day}>{day} · outside explorer window · coverage unknown</option>
              )}
              {days.map((entry) => (
                <option key={entry.date} value={entry.date}>
                  {dayLabel(entry)}
                </option>
              ))}
            </select>
          </label>
          <ActorActivity events={selectedEvents} />
        </section>
      )}
    </details>
  );
}

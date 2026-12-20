import { memo, useMemo, useState } from 'react';
import type { Event } from '../types';
import { EventRow } from './EventRow';
import { countEventsByDay, timelinePage } from '../lib/timelinePage';

export const INITIAL_VISIBLE_EVENTS = 500;
const VISIBLE_EVENT_STEP = 500;

type Props = {
  events: Event[];
  filterKey: string;
  onSelectRepo?: (repo: string) => void;
  onSelectActor?: (actor: string) => void;
};

export const Timeline = memo(TimelineImpl);

function TimelineImpl({ events, filterKey, onSelectRepo, onSelectActor }: Props) {
  const [page, setPage] = useState<{ filterKey: string; limit: number } | null>(null);
  const limit = page?.filterKey === filterKey ? page.limit : INITIAL_VISIBLE_EVENTS;
  if (page && page.filterKey !== filterKey) setPage(null);

  const totals = useMemo(() => countEventsByDay(events), [events]);
  const groups = useMemo(() => timelinePage(events, totals, limit), [events, totals, limit]);
  const shown = Math.min(limit, events.length);
  const hiddenCount = events.length - shown;

  if (events.length === 0) {
    return <div className="text-zinc-500 px-2 py-8">No events match the current filters.</div>;
  }

  return (
    <div className="pb-12">
      {groups.map(({ date, events: dayEvents, shown: shownToday }) => (
        <section key={date}>
          <div className="sticky top-0 sm:top-(--filter-bar-h) bg-zinc-950/95 backdrop-blur px-2 py-1 text-zinc-500 text-xs border-b border-zinc-900">
            {`---- ${date} ----`}
            <span className="ml-2 text-zinc-700">{shownToday}</span>
          </div>
          <div>
            {dayEvents.map((e) => (
              <EventRow
                key={e.id}
                event={e}
                onSelectRepo={onSelectRepo}
                onSelectActor={onSelectActor}
              />
            ))}
          </div>
        </section>
      ))}
      {hiddenCount > 0 && (
        <div className="px-2 py-4 text-xs text-zinc-600">
          <button
            type="button"
            onClick={() =>
              setPage((previous) => {
                const previousLimit =
                  previous?.filterKey === filterKey ? previous.limit : INITIAL_VISIBLE_EVENTS;
                return {
                  filterKey,
                  limit: Math.min(previousLimit + VISIBLE_EVENT_STEP, events.length),
                };
              })
            }
            className="border border-zinc-800 px-2 py-1 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700 transition"
          >
            show {Math.min(VISIBLE_EVENT_STEP, hiddenCount).toLocaleString()} more
          </button>
          <span className="ml-2">
            {shown.toLocaleString()} of {events.length.toLocaleString()}
          </span>
        </div>
      )}
    </div>
  );
}

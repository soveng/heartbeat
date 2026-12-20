import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Event } from '../types';
import { EventRow } from './EventRow';
import { countEventsByDay, timelinePage } from '../lib/timelinePage';

export const INITIAL_VISIBLE_EVENTS = 500;
const VISIBLE_EVENT_STEP = 500;

type Props = {
  events: Event[];
  filterKey: string;
  duplicateRepoNames?: ReadonlySet<string>;
  onSelectRepo?: (repo: string) => void;
  onSelectActor?: (actor: string) => void;
};

export const Timeline = memo(TimelineImpl);

function TimelineImpl({
  events,
  filterKey,
  duplicateRepoNames,
  onSelectRepo,
  onSelectActor,
}: Props) {
  const [page, setPage] = useState<{ filterKey: string; limit: number } | null>(null);
  const limit = page?.filterKey === filterKey ? page.limit : INITIAL_VISIBLE_EVENTS;
  if (page && page.filterKey !== filterKey) setPage(null);

  const totals = useMemo(() => countEventsByDay(events), [events]);
  const groups = useMemo(() => timelinePage(events, totals, limit), [events, totals, limit]);
  const shown = Math.min(limit, events.length);
  const hiddenCount = events.length - shown;
  const continuation =
    hiddenCount > 0 && limit > INITIAL_VISIBLE_EVENTS ? events[limit - VISIBLE_EVENT_STEP] : null;

  const list = useRef<HTMLDivElement>(null);
  const pager = useRef<HTMLButtonElement>(null);
  const focusAfterExpansion = useRef<number | null>(null);

  useLayoutEffect(() => {
    const index = focusAfterExpansion.current;
    focusAfterExpansion.current = null;
    if (index === null) return;
    const target = list.current?.querySelectorAll<HTMLAnchorElement>('[data-event-title]')[index];
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }, [shown]);

  const countLabel =
    shown === 0
      ? 'No events match the current filters.'
      : `Showing ${shown.toLocaleString()} of ${events.length.toLocaleString()} matching ${events.length === 1 ? 'event' : 'events'}`;
  const jumpToPager = () => {
    pager.current?.focus({ preventScroll: true });
    pager.current?.scrollIntoView({ block: 'nearest' });
  };
  const pagerJump = (
    <div key="skip-to-load-more" className="relative">
      <button
        type="button"
        onClick={jumpToPager}
        className="sr-only focus:not-sr-only focus:absolute focus:top-0 focus:left-3 focus:z-2 focus:border focus:border-rule focus:bg-panel focus:px-2 focus:py-1 focus:text-xs focus:text-bone"
      >
        Skip to load more
      </button>
    </div>
  );

  return (
    <div ref={list}>
      <p role="status" className="px-3 py-1 text-xs text-muted">
        {countLabel}
      </p>
      {hiddenCount > 0 && pagerJump}
      {groups.map(({ date, events: dayEvents, shown: shownToday, total }) => (
        <section key={date}>
          <h2
            aria-label={`${date}, ${shownToday === total ? total : `${shownToday} of ${total}`} events`}
            className="sticky top-0 z-1 border-b border-rule bg-ink px-2 py-1 text-xs text-bone sm:top-(--filter-bar-h)"
          >
            {`---- ${date} ----`}
            <span className="ml-2 text-muted">
              {shownToday === total ? total : `${shownToday}/${total}`}
            </span>
          </h2>
          <div>
            {dayEvents.flatMap((event) => {
              const row = (
                <EventRow
                  key={event.id}
                  event={event}
                  duplicateRepoNames={duplicateRepoNames}
                  onSelectRepo={onSelectRepo}
                  onSelectActor={onSelectActor}
                />
              );
              return event === continuation ? [row, pagerJump] : row;
            })}
          </div>
        </section>
      ))}
      {hiddenCount > 0 && (
        <div className="px-3 py-4 text-xs text-muted">
          <button
            ref={pager}
            type="button"
            onClick={(e) => {
              if (
                e.detail === 0 ||
                (hiddenCount <= VISIBLE_EVENT_STEP && document.activeElement === e.currentTarget)
              ) {
                focusAfterExpansion.current = shown;
              }
              setPage((previous) => {
                const previousLimit =
                  previous?.filterKey === filterKey ? previous.limit : INITIAL_VISIBLE_EVENTS;
                return {
                  filterKey,
                  limit: Math.min(previousLimit + VISIBLE_EVENT_STEP, events.length),
                };
              });
            }}
            className="border border-rule px-2 py-1 hover:border-bone hover:text-bone transition-colors"
          >
            Show {Math.min(VISIBLE_EVENT_STEP, hiddenCount).toLocaleString()} more
          </button>
        </div>
      )}
    </div>
  );
}

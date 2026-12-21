import { memo, useState } from 'react';
import { GITLAB_REPO_PREFIX, type Event } from '../types';
import { eventTypeMeta } from '../eventTypes';
import { RepoLabel } from './RepoLabel';
import { utcTimestamp } from '../lib/timelinePage';

type Props = {
  event: Event;
  duplicateRepoNames?: ReadonlySet<string>;
  onSelectRepo?: (repo: string) => void;
  onSelectActor?: (actor: string) => void;
};

const FILTER_BUTTON_BASE = 'transition-colors truncate text-left cursor-pointer';

function FilterButton({
  value,
  label,
  onSelect,
  className,
  children,
}: {
  value: string;
  label: string;
  onSelect?: (value: string) => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect?.(value)}
      aria-label={label}
      title={value}
      className={`${FILTER_BUTTON_BASE} ${className}`}
    >
      {children}
    </button>
  );
}

export const EventRow = memo(EventRowImpl);

function EventRowImpl({ event, duplicateRepoNames, onSelectRepo, onSelectActor }: Props) {
  const [titleExpanded, setTitleExpanded] = useState(false);
  const meta = eventTypeMeta(event.type, event.repo.startsWith(GITLAB_REPO_PREFIX) ? 'MR' : 'PR');
  const time = utcTimestamp(event.timestamp).slice(11, 16);
  const title = event.title.trim() ? event.title : event.shortId;
  const canExpandTitle = title.length > 20;
  const hasActor = Boolean(event.actor.trim());

  return (
    <div className="flex flex-wrap items-baseline gap-x-3 px-2 py-1 text-sm leading-6 hover:bg-panel sm:py-0.5">
      <time
        dateTime={event.timestamp}
        aria-label={`${time} UTC`}
        className="shrink-0 text-muted tabular-nums"
      >
        {time}
      </time>
      <span
        aria-hidden="true"
        className={`${meta.colorClass} w-4 shrink-0 text-center`}
        title={meta.label}
      >
        {meta.sigil}
      </span>
      <a
        href={event.url}
        target="_blank"
        rel="noreferrer noopener"
        title={event.shortId}
        aria-label={`Open ${meta.label} ${event.shortId}`}
        className={`${meta.colorClass} max-w-[8rem] shrink-0 truncate tabular-nums hover:underline ${event.type === 'commit' ? 'hidden sm:inline' : ''}`}
      >
        {event.shortId}
      </a>
      <FilterButton
        value={event.repo}
        label={`Filter by repository ${event.repo}`}
        onSelect={onSelectRepo}
        className="max-w-[40vw] min-w-0 text-bone hover:text-bone sm:max-w-[14rem]"
      >
        <RepoLabel repo={event.repo} duplicateNames={duplicateRepoNames} />
      </FilterButton>
      {hasActor ? (
        <FilterButton
          value={event.actor}
          label={`Filter by developer ${event.actor}`}
          onSelect={onSelectActor}
          className="min-w-0 max-w-[8rem] text-emerald-300 hover:text-emerald-200 sm:max-w-[10rem]"
        >
          {event.actor}
        </FilterButton>
      ) : (
        <span className="text-muted">unknown</span>
      )}
      <div className="flex min-w-0 basis-full items-baseline gap-1 pl-2 sm:flex-1 sm:basis-24 sm:pl-0">
        <a
          href={event.url}
          target="_blank"
          rel="noreferrer noopener"
          className={`min-w-0 flex-1 text-bone ${canExpandTitle && !titleExpanded ? 'truncate' : 'wrap-anywhere'}`}
          title={title}
          aria-label={`${meta.label}: ${title}`}
          data-event-title=""
        >
          <span className="mr-1 text-muted sm:hidden" aria-hidden="true">
            └─
          </span>
          {title}
        </a>
        {canExpandTitle && (
          <button
            type="button"
            aria-expanded={titleExpanded}
            aria-label={titleExpanded ? 'Collapse event title' : 'Show full event title'}
            title={titleExpanded ? 'Collapse title' : 'Show full title'}
            onClick={() => setTitleExpanded(!titleExpanded)}
            className="min-w-6 shrink-0 text-muted hover:text-bone"
          >
            {titleExpanded ? '−' : '…'}
          </button>
        )}
      </div>
    </div>
  );
}

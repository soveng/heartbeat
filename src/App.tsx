import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EVENT_TYPES, GITLAB_REPO_PREFIX, type EventType } from './types';
import { eventTypeMeta, type RequestLabel } from './eventTypes';
import { useEventSnapshot } from './lib/useEventSnapshot';
import { useUrlFilters } from './lib/useUrlFilters';
import {
  filterEvents,
  findDuplicateRepoNames,
  indexRepoNames,
  matchRepoNames,
  reposInGroups,
  resolveRepoSelection,
  toggleRepoSelection,
} from './lib/filterEvents';
import { filterKey } from './lib/timelinePage';
import { selectActivityEvents } from './lib/explorer';
import { Timeline } from './components/Timeline';
import { FilterBar } from './components/FilterBar';
import { SnapshotInfo } from './components/SnapshotInfo';
import { ActivityExplorer } from './components/ActivityExplorer';
import { ExportButton } from './components/ExportButton';

export function App() {
  const { state: snapshot, freshness, retry } = useEventSnapshot();
  const data = 'data' in snapshot ? snapshot.data : null;

  const { filters, control, update, reset } = useUrlFilters();
  const query = filters.q.trim().toLowerCase();
  const [reposExpanded, setReposExpanded] = useState(false);
  const resultsRef = useRef<HTMLElement>(null);
  const lastRowControl = useRef<Element | null>(null);
  const markUrl = `${import.meta.env.BASE_URL}soveng-mark.svg`;

  const resetAll = () => {
    reset();
    setReposExpanded(false);
  };

  useLayoutEffect(() => {
    const target = lastRowControl.current;
    lastRowControl.current = null;
    if (target && !target.isConnected) resultsRef.current?.focus();
  }, [filters]);

  const filterBarRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const target = resultsRef.current;
    if (snapshot.status === 'loading' || !target || document.activeElement !== target) return;

    const header = filterBarRef.current;
    const covered =
      header && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
    const top = target.getBoundingClientRect().top;
    if (top < covered || top + 24 > window.innerHeight) {
      window.scrollBy(0, top - covered - 24);
    }
  }, [snapshot.status]);

  // Keep sticky day headings below the desktop filter bar.
  useEffect(() => {
    const el = filterBarRef.current;
    if (!el) return;
    const update = () => {
      document.documentElement.style.setProperty('--filter-bar-h', `${el.offsetHeight}px`);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--filter-bar-h');
    };
  }, []);

  const { repoNames, totals, duplicateRepoNames, requestLabel } = useMemo(() => {
    const repoNames = new Set(data?.repos);
    const totals: Partial<Record<EventType, number>> = {};
    for (const event of data?.events ?? []) {
      repoNames.add(event.repo);
      totals[event.type] = (totals[event.type] ?? 0) + 1;
    }
    const hasGitLab = [...repoNames].some((repo) => repo.startsWith(GITLAB_REPO_PREFIX));
    const hasGitHub = [...repoNames].some((repo) => !repo.startsWith(GITLAB_REPO_PREFIX));
    const requestLabel: RequestLabel = hasGitLab ? (hasGitHub ? 'PR/MR' : 'MR') : 'PR';
    return {
      repoNames,
      totals,
      duplicateRepoNames: findDuplicateRepoNames(repoNames),
      requestLabel,
    };
  }, [data]);
  const groupRepos = useMemo(
    () => (data ? reposInGroups(data.groups, filters.groups) : null),
    [data, filters.groups],
  );
  const repoNamesIndex = useMemo(
    () => indexRepoNames(repoNames, data?.aliases, data?.canonicalNames),
    [repoNames, data],
  );
  const repoSelection = useMemo(
    () => resolveRepoSelection(filters.repos, repoNamesIndex),
    [filters.repos, repoNamesIndex],
  );
  // Preserve the match set when a query edit finds the same repositories.
  const matchingRepoKey = useMemo(() => {
    const matches = matchRepoNames(repoNamesIndex, groupRepos, query);
    return matches && JSON.stringify([...matches].sort());
  }, [repoNamesIndex, groupRepos, query]);
  const matchingRepos = useMemo(
    () => (matchingRepoKey === null ? null : new Set<string>(JSON.parse(matchingRepoKey))),
    [matchingRepoKey],
  );
  const repoChips = useMemo(
    () => data?.repos.filter((repo) => !matchingRepos || matchingRepos.has(repo)) ?? [],
    [data, matchingRepos],
  );
  const criteria = useMemo(
    () => ({
      matchingRepos,
      repoSelection,
      typeSelection: filters.types,
      actorSelection: filters.devs,
    }),
    [matchingRepos, repoSelection, filters.types, filters.devs],
  );
  const matchingEvents = useMemo(
    () => (data ? filterEvents(data.events, criteria) : []),
    [data, criteria],
  );
  const filtered = useMemo(
    () => (data ? selectActivityEvents(data, matchingEvents, filters.day) : matchingEvents),
    [data, matchingEvents, filters.day],
  );
  const pagingKey = useMemo(() => filterKey(criteria, filters.day), [criteria, filters.day]);
  const onSelectRepo = useCallback(
    (repo: string) => {
      lastRowControl.current = document.activeElement;
      update({ repos: new Set([repo]) });
    },
    [update],
  );
  const onSelectActor = useCallback(
    (actor: string) => {
      lastRowControl.current = document.activeElement;
      update({ devs: new Set([actor]) });
    },
    [update],
  );
  const onToggleRepo = (repo: string) => {
    update({ repos: toggleRepoSelection(filters.repos, repo, repoNamesIndex) });
  };

  const fmt = (n: number) => n.toLocaleString();
  const statParts: string[] = [];
  for (const type of EVENT_TYPES) {
    const total = totals[type];
    const { label, plural } = eventTypeMeta(type, requestLabel);
    if (total) statParts.push(`${fmt(total)} ${total === 1 ? label : plural}`);
  }
  const catalogStatus = data?.catalog
    ? `${fmt(data.catalog.projectCount)} project(s) - ${fmt(data.catalog.skippedLinkCount)} skipped link(s) - ${fmt(data.catalog.emptyGroups.length)} empty group(s)`
    : null;

  const loadFailed =
    snapshot.status === 'malformed' ||
    snapshot.status === 'request-failure' ||
    snapshot.status === 'timeout';
  let loadStatus = 'Activity loaded.';
  let loadStatusClass = 'sr-only';
  if (snapshot.status === 'loading') {
    loadStatus = 'Loading activity…';
    loadStatusClass = 'absolute inset-x-0 top-0 p-6 text-muted';
  } else if (loadFailed) {
    loadStatus =
      snapshot.status === 'malformed' ? 'Activity data is unreadable.' : 'Could not load activity.';
    loadStatusClass = 'px-6 pt-6 text-red-300';
  } else if (snapshot.status === 'quiet') {
    loadStatus = 'This snapshot contains no observed events.';
    loadStatusClass = 'px-3 py-4 text-muted';
  }

  const retrySnapshot = () => {
    resultsRef.current?.focus({ preventScroll: true });
    retry();
  };
  const clearResults = () => {
    resultsRef.current?.focus();
    resetAll();
  };

  return (
    <div className="min-h-full">
      <a
        href="#results"
        className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-panel focus:p-2"
      >
        Skip to activity
      </a>
      <header
        ref={filterBarRef}
        className="z-10 space-y-1.5 border-b border-accent bg-ink px-3 py-2 sm:sticky sm:space-y-2 sm:top-0 sm:max-h-[62vh] sm:overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetAll}
              className="shrink-0 cursor-pointer transition-opacity hover:opacity-80"
              title="Reset all filters"
              aria-label="Reset all filters"
            >
              <img src={markUrl} alt="" className="h-7 w-7 filter-[brightness(0)_invert(1)]" />
            </button>
            <h1 className="text-base font-medium text-bone">heartbeat</h1>
          </div>
          <a
            href="https://soveng.com/"
            target="_blank"
            rel="noreferrer noopener"
            className="text-right text-xs text-muted hover:text-bone"
          >
            Sovereign Engineering
          </a>
        </div>
        {data && (
          <>
            <SnapshotInfo data={data} freshness={freshness} requestLabel={requestLabel} />
            <FilterBar
              groups={data.groups}
              filteredRepos={repoChips}
              duplicateRepoNames={duplicateRepoNames}
              reposExpanded={reposExpanded}
              setReposExpanded={setReposExpanded}
              groupFilter={control('groups')}
              repoFilter={{
                ...control('repos'),
                selected: repoSelection,
                toggle: onToggleRepo,
              }}
              typeFilter={control('types')}
              actorFilter={control('devs')}
              repoQuery={filters.q}
              setRepoQuery={(q) => update({ q })}
              requestLabel={requestLabel}
            />
          </>
        )}
      </header>
      <main id="results" aria-label="Activity" ref={resultsRef} tabIndex={-1} className="relative">
        <p role="status" className={loadStatusClass}>
          {loadStatus}
        </p>
        {data && (
          <div className="flex items-start justify-between gap-2 border-b border-rule px-3 py-2 text-xs text-muted">
            <ActivityExplorer
              data={data}
              matchingEvents={matchingEvents}
              selectedEvents={filtered}
              day={filters.day}
              setDay={(day) => update({ day })}
            />
            <ExportButton data={data} events={filtered} filters={filters} />
          </div>
        )}
        {loadFailed && (
          <div className="px-6 pt-3 pb-6">
            <button type="button" onClick={retrySnapshot} className="border border-muted px-2 py-1">
              Retry
            </button>
          </div>
        )}
        {snapshot.status === 'ready' && (
          <>
            <Timeline
              events={filtered}
              filterKey={pagingKey}
              duplicateRepoNames={duplicateRepoNames}
              onSelectRepo={onSelectRepo}
              onSelectActor={onSelectActor}
            />
            {!filtered.length && (
              <div className="px-3 pb-8">
                <button
                  type="button"
                  onClick={clearResults}
                  className="border border-muted px-2 py-1"
                >
                  Clear all filters
                </button>
              </div>
            )}
          </>
        )}
      </main>
      {snapshot.status !== 'loading' && (
        <footer className="space-y-1 border-t border-rule px-3 py-4 text-xs text-muted">
          {data && (
            <>
              <p>
                {fmt(data.events.length)} total events
                {statParts.length > 0 ? ` · ${statParts.join(', ')}` : ''}
              </p>
              {catalogStatus && <p>catalog {catalogStatus}</p>}
            </>
          )}
          <nav aria-label="Project links" className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
            <a href="https://soveng.com/projects/" className="text-bone">
              Project archive
            </a>
            <a
              href="https://github.com/soveng/website/edit/master/content/projects.json"
              className="text-bone"
            >
              Edit project catalog
            </a>
            <a href="https://github.com/soveng/heartbeat" className="text-bone">
              Heartbeat source
            </a>
          </nav>
        </footer>
      )}
    </div>
  );
}

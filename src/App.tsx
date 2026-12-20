import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useEventSnapshot } from './lib/useEventSnapshot';
import { useUrlFilters } from './lib/useUrlFilters';
import {
  filterEvents,
  findDuplicateRepoNames,
  matchRepoNames,
  reposInGroups,
  resolveRepoSelection,
  toggleRepoSelection,
} from './lib/filterEvents';
import { filterKey } from './lib/timelinePage';
import { Timeline } from './components/Timeline';
import { FilterBar } from './components/FilterBar';
import { SnapshotInfo } from './components/SnapshotInfo';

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

  // Track the filter bar's height so day headers in the Timeline can
  // stick just below it on desktop instead of being hidden behind it.
  const filterBarRef = useRef<HTMLElement>(null);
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

  const { repoNames, totals, duplicateRepoNames } = useMemo(() => {
    const repoNames = new Set(data?.repos);
    const totals: Record<string, number> = {};
    for (const event of data?.events ?? []) {
      repoNames.add(event.repo);
      totals[event.type] = (totals[event.type] ?? 0) + 1;
    }
    return { repoNames, totals, duplicateRepoNames: findDuplicateRepoNames(repoNames) };
  }, [data]);
  const groupRepos = useMemo(
    () => (data ? reposInGroups(data.groups, filters.groups) : null),
    [data, filters.groups],
  );
  const aliases = data?.aliases;
  const repoSelection = useMemo(
    () => resolveRepoSelection(filters.repos, aliases),
    [filters.repos, aliases],
  );
  const matchingRepos = useMemo(
    () => matchRepoNames(repoNames, groupRepos, query, aliases),
    [repoNames, groupRepos, query, aliases],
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
  const filtered = useMemo(
    () => (data ? filterEvents(data.events, criteria) : []),
    [data, criteria],
  );
  const pagingKey = useMemo(() => filterKey(criteria), [criteria]);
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
    update({ repos: toggleRepoSelection(filters.repos, repo, aliases) });
  };

  const fmt = (n: number) => n.toLocaleString();
  const statParts: string[] = [];
  const pushStat = (n: number, singular: string, plural = singular + 's') => {
    if (n > 0) statParts.push(`${fmt(n)} ${n === 1 ? singular : plural}`);
  };
  pushStat(totals.commit ?? 0, 'commit');
  pushStat(totals.pr_opened ?? 0, 'PR opened', 'PRs opened');
  pushStat(totals.pr_merged ?? 0, 'PR merged', 'PRs merged');
  pushStat(totals.pr_closed ?? 0, 'PR closed', 'PRs closed');
  pushStat(totals.issue_opened ?? 0, 'issue opened', 'issues opened');
  pushStat(totals.issue_closed ?? 0, 'issue closed', 'issues closed');
  pushStat(totals.release ?? 0, 'release');
  const catalogStatus = data?.catalog
    ? `${fmt(data.catalog.projectCount)} project(s) - ${fmt(data.catalog.skippedLinkCount)} skipped link(s) - ${fmt(data.catalog.emptyGroups.length)} empty group(s)`
    : null;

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
            <SnapshotInfo data={data} freshness={freshness} />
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
            />
          </>
        )}
      </header>
      <main id="results" aria-label="Activity" ref={resultsRef} tabIndex={-1} className="relative">
        {snapshot.status === 'loading' && (
          <p role="status" className="absolute inset-x-0 top-0 p-6 text-muted">
            Loading activity…
          </p>
        )}
        {'message' in snapshot && (
          <div className="space-y-3 p-6">
            <p role="status" className="text-red-300">
              {snapshot.status === 'malformed'
                ? 'Activity data is unreadable.'
                : 'Could not load activity.'}
            </p>
            <button type="button" onClick={retrySnapshot} className="border border-muted px-2 py-1">
              Retry
            </button>
          </div>
        )}
        {snapshot.status === 'quiet' && (
          <p role="status" className="px-3 py-8 text-muted">
            No activity in this snapshot’s {snapshot.data.windowDays}-day window.
          </p>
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

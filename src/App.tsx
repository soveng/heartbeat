import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useEventSnapshot } from './lib/useEventSnapshot';
import { useUrlFilters } from './lib/useUrlFilters';
import {
  filterEvents,
  matchRepoNames,
  reposInGroups,
  resolveRepoSelection,
  toggleRepoSelection,
} from './lib/filterEvents';
import { filterKey } from './lib/timelinePage';
import { Timeline } from './components/Timeline';
import { FilterBar } from './components/FilterBar';

export function App() {
  const { state: snapshot } = useEventSnapshot();
  const data = 'data' in snapshot ? snapshot.data : null;

  const { filters, control, update, reset } = useUrlFilters();
  const query = filters.q.trim().toLowerCase();

  // Track the filter bar's height so day headers in the Timeline can
  // stick just below it on desktop instead of being hidden behind it.
  const filterBarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = filterBarRef.current;
    if (!el) return;
    const update = () => {
      document.documentElement.style.setProperty('--filter-bar-h', `${el.offsetHeight}px`);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  const { repoNames, totals } = useMemo(() => {
    const repoNames = new Set(data?.repos);
    const totals: Record<string, number> = {};
    for (const event of data?.events ?? []) {
      repoNames.add(event.repo);
      totals[event.type] = (totals[event.type] ?? 0) + 1;
    }
    return { repoNames, totals };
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
  const onSelectRepo = useCallback((repo: string) => update({ repos: new Set([repo]) }), [update]);
  const onSelectActor = useCallback(
    (actor: string) => update({ devs: new Set([actor]) }),
    [update],
  );
  const onToggleRepo = (repo: string) => {
    update({ repos: toggleRepoSelection(filters.repos, repo, aliases) });
  };

  if ('message' in snapshot) {
    return (
      <div className="p-6 text-red-400">
        <p>Failed to load events: {snapshot.message}</p>
        <p className="text-zinc-500 text-sm mt-2">
          Run <code className="text-zinc-300">bun run fetch</code> first to populate{' '}
          <code className="text-zinc-300">public/data/events.json</code>.
        </p>
      </div>
    );
  }

  if (!data) {
    return <div className="p-6 text-zinc-500">loading...</div>;
  }

  const generated = new Date(data.generatedAt);
  const generatedLabel = isNaN(generated.getTime())
    ? 'never'
    : generated.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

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
  const catalogStatus = data.catalog
    ? `${fmt(data.catalog.projectCount)} project(s) - ${fmt(data.catalog.skippedLinkCount)} skipped link(s) - ${fmt(data.catalog.emptyGroups.length)} empty group(s)`
    : null;

  return (
    <div className="min-h-full">
      <div ref={filterBarRef} className="sm:sticky sm:top-0 z-10">
        <FilterBar
          repos={data.repos}
          groups={data.groups}
          filteredRepos={repoChips}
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
          resetFilters={reset}
        />
      </div>
      <Timeline
        events={filtered}
        filterKey={pagingKey}
        onSelectRepo={onSelectRepo}
        onSelectActor={onSelectActor}
      />
      <footer className="px-3 py-4 text-xs text-zinc-600 border-t border-zinc-900 space-y-1">
        <div>
          {fmt(data.events.length)} events: {statParts.join(', ')}
        </div>
        <div>
          last fetched {generatedLabel} - window {data.windowDays}d - {data.repos.length} repo(s)
        </div>
        {catalogStatus && <div title={data.catalog?.source}>catalog {catalogStatus}</div>}
        <div>
          repo missing?{' '}
          <a
            href="https://github.com/soveng/heartbeat"
            target="_blank"
            rel="noreferrer noopener"
            className="text-zinc-500 hover:text-zinc-300 transition-colors"
          >
            create a PR
          </a>
        </div>
      </footer>
    </div>
  );
}

import { useMemo, useRef, type ReactNode } from 'react';
import { EVENT_TYPES } from '../types';
import { EVENT_TYPE_META } from '../eventTypes';
import type { FilterControl } from '../lib/useUrlFilters';
import { RepoLabel } from './RepoLabel';

const CHIP_BASE =
  'max-w-full px-1.5 py-1 sm:px-2 sm:py-0.5 text-xs rounded border transition-colors';
const CHIP_IDLE = 'border-zinc-500 text-zinc-400 hover:text-zinc-200 hover:border-zinc-300';
const CHIP_ACTIVE = 'border-zinc-400 bg-zinc-800 text-zinc-100';
const ROW_LABEL = 'text-zinc-400 text-xs shrink-0 w-14';
const chipClass = (active = false) => `${CHIP_BASE} ${active ? CHIP_ACTIVE : CHIP_IDLE}`;

type Props = {
  groups: Record<string, string[]>;
  filteredRepos: string[];
  duplicateRepoNames: ReadonlySet<string>;
  reposExpanded: boolean;
  setReposExpanded: (expanded: boolean) => void;
  groupFilter: FilterControl;
  repoFilter: FilterControl;
  typeFilter: FilterControl;
  actorFilter: FilterControl;
  repoQuery: string;
  setRepoQuery: (next: string) => void;
};

function Chip({
  active,
  onClick,
  children,
  label,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  label?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      title={title}
      className={`${chipClass(active)} wrap-anywhere`}
    >
      {children}
    </button>
  );
}

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="text-xs text-zinc-400 hover:text-zinc-200"
    >
      clear
    </button>
  );
}

function ChipRow({
  label,
  clearLabel,
  onClear,
  compactLabel,
  children,
}: {
  label: string;
  clearLabel: string;
  onClear?: () => void;
  compactLabel?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label.slice(0, -1)}
      className="flex flex-wrap items-center gap-1.5"
    >
      <span aria-hidden="true" className={`${ROW_LABEL} ${compactLabel ? 'hidden sm:inline' : ''}`}>
        {label}
      </span>
      {children}
      {onClear && <ClearButton label={clearLabel} onClick={onClear} />}
    </div>
  );
}

export function FilterBar({
  groups,
  filteredRepos,
  duplicateRepoNames,
  reposExpanded,
  setReposExpanded,
  groupFilter,
  repoFilter,
  typeFilter,
  actorFilter,
  repoQuery,
  setRepoQuery,
}: Props) {
  const search = useRef<HTMLInputElement>(null);
  const disclosure = useRef<HTMLButtonElement>(null);
  const groupNames = useMemo(() => Object.keys(groups).sort(), [groups]);
  const selectedActors = actorFilter.selected;
  const selectedRepos = repoFilter.selected;
  const unselectedMatches = useMemo(
    () => filteredRepos.filter((repo) => !selectedRepos?.has(repo)),
    [filteredRepos, selectedRepos],
  );
  const matchLabel = `${filteredRepos.length.toLocaleString()} ${repoQuery ? 'matching ' : ''}${filteredRepos.length === 1 ? 'repo' : 'repos'}`;
  const clearIfActive = (control: FilterControl) => {
    if (!control.selected) return undefined;
    return () => {
      search.current?.focus();
      control.clear();
    };
  };

  const repoChip = (repo: string, active: boolean) => (
    <Chip
      key={repo}
      active={active}
      onClick={() => {
        disclosure.current?.focus();
        repoFilter.toggle(repo);
      }}
      label={`Filter by repository ${repo}`}
      title={repo}
    >
      <RepoLabel repo={repo} duplicateNames={duplicateRepoNames} />
    </Chip>
  );

  return (
    <div className="space-y-1.5 sm:space-y-2">
      {groupNames.length > 0 && (
        <ChipRow
          compactLabel
          label="group:"
          clearLabel="Clear groups"
          onClear={clearIfActive(groupFilter)}
        >
          {groupNames.map((group) => (
            <Chip
              key={group}
              active={groupFilter.selected?.has(group) ?? false}
              onClick={() => groupFilter.toggle(group)}
            >
              {group}
            </Chip>
          ))}
        </ChipRow>
      )}

      <div className="flex items-center gap-1.5">
        <label htmlFor="repo-search" className={ROW_LABEL}>
          filter:
          <span className="sr-only"> repository name</span>
        </label>
        <input
          id="repo-search"
          ref={search}
          type="search"
          value={repoQuery}
          onChange={(e) => setRepoQuery(e.target.value)}
          placeholder="repo name"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          className={`${chipClass(Boolean(repoQuery))} min-w-0 flex-1 max-w-48 placeholder:text-zinc-400`}
        />
        {repoQuery && (
          <ClearButton
            label="Clear search"
            onClick={() => {
              search.current?.focus();
              setRepoQuery('');
            }}
          />
        )}
      </div>

      <div className="space-y-2">
        <ChipRow label="repos:" clearLabel="Clear repositories" onClear={clearIfActive(repoFilter)}>
          <button
            ref={disclosure}
            type="button"
            aria-expanded={reposExpanded}
            aria-controls="repo-matches"
            onClick={() => setReposExpanded(!reposExpanded)}
            className={chipClass()}
          >
            {reposExpanded ? `hide ${matchLabel}` : `show ${matchLabel}`}
          </button>
          {selectedRepos && [...selectedRepos].map((repo) => repoChip(repo, true))}
        </ChipRow>
        <div id="repo-matches" hidden={!reposExpanded}>
          {reposExpanded && (
            <div className="flex max-h-40 flex-wrap items-center gap-1.5 overflow-y-auto p-1 sm:max-h-[32vh]">
              {unselectedMatches.length > 0 ? (
                unselectedMatches.map((repo) => repoChip(repo, false))
              ) : (
                <span className="text-xs text-zinc-400">
                  {filteredRepos.length ? 'All matching repos selected.' : 'No matching repos.'}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <ChipRow
        compactLabel
        label="types:"
        clearLabel="Clear event types"
        onClear={clearIfActive(typeFilter)}
      >
        {EVENT_TYPES.map((type) => {
          const meta = EVENT_TYPE_META[type];
          return (
            <Chip
              key={type}
              active={typeFilter.selected?.has(type) ?? false}
              onClick={() => typeFilter.toggle(type)}
            >
              <span aria-hidden="true" className={`${meta.colorClass} mr-1`}>
                {meta.sigil}
              </span>
              {meta.label}
            </Chip>
          );
        })}
      </ChipRow>

      {selectedActors && (
        <ChipRow label="dev:" clearLabel="Clear developers" onClear={clearIfActive(actorFilter)}>
          {[...selectedActors].sort().map((actor) => (
            <Chip
              key={actor}
              active
              onClick={() => {
                search.current?.focus();
                actorFilter.toggle(actor);
              }}
              label={`Filter by developer ${actor}`}
            >
              {actor}
            </Chip>
          ))}
        </ChipRow>
      )}
    </div>
  );
}

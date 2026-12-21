import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { failureReason, RefreshError, requestBudget, requestSignal } from './refreshError';
import { listPublicOwnerRepos } from './github';
import { GITLAB_PROJECT_PATH, GITLAB_REPO_PREFIX } from '../src/types';

export const DEFAULT_PROJECTS_JSON_URL =
  'https://raw.githubusercontent.com/soveng/website/master/content/projects.json';

// Review intentional removals alongside changes to the website catalog.
const REQUIRED_COHORTS = [
  'SEC-01',
  'SEC-02',
  'SEC-03',
  'SEC-04',
  'SEC-05',
  'SEC-06',
  'SEC-07',
  'SEC-08',
];
const REQUIRED_OWNERS = ['totemize', 'beacon21m', 'Routstr'];

const LinkSchema = z.object({
  link: z.string().optional().nullable(),
});

const ShowcaseProjectSchema = z.object({
  name: z.string(),
  cohort: z.string().optional(),
  link: z.string().optional().nullable(),
  links: z.array(LinkSchema).optional(),
  extraLinks: z.array(LinkSchema).optional(),
});

const ShowcaseProjectsSchema = z.array(ShowcaseProjectSchema).min(1);

export type ShowcaseProject = z.infer<typeof ShowcaseProjectSchema>;
export type GithubOwnerRepoLister = (owner: string) => Promise<string[]>;

export type GithubReference =
  | { type: 'repo'; repo: string }
  | { type: 'owner'; owner: string }
  | { type: 'skip' };

export type RepoGroupConfig = {
  repos: string[];
  groups: Record<string, string[]>;
  emptyGroups: string[];
  skippedLinkCount: number;
  gitlabLinkCount: number;
  source: string;
  projectCount: number;
  ownerCount: number;
};

type BuildOptions = {
  additionalOwners?: string[];
  source?: string;
};

type LoadRepoConfigOptions = BuildOptions & {
  projectsSource?: string;
  signal?: AbortSignal;
  takeRequest?: () => void;
  listOwnerRepos?: GithubOwnerRepoLister;
};

function compareIds(a: string, b: string): number {
  return a.toLowerCase().localeCompare(b.toLowerCase()) || a.localeCompare(b);
}

function normalizeRepoId(owner: string, repo: string): string | null {
  const normalizedRepo = repo.replace(/\.git$/i, '');
  const candidate = `${owner}/${normalizedRepo}`;
  return /^[a-z0-9-]+\/[a-z0-9._-]+$/i.test(candidate) ? candidate : null;
}

function githubHostname(hostname: string): boolean {
  return hostname.toLowerCase() === 'github.com' || hostname.toLowerCase() === 'www.github.com';
}

export function githubReferenceFromUrl(rawUrl: string): GithubReference {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { type: 'skip' };
  }

  if (!githubHostname(url.hostname)) return { type: 'skip' };

  try {
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const owner = parts[0] === 'orgs' ? parts[1] : parts[0];
    if (owner && /^[a-z0-9-]+$/i.test(owner)) {
      if (parts[0] === 'orgs' || parts.length === 1) return { type: 'owner', owner };
      const repo = normalizeRepoId(owner, parts[1]);
      if (repo) return { type: 'repo', repo };
    }
  } catch {
    // Malformed escapes still identify a GitHub target. Do not count them as site links.
  }
  throw new RefreshError('Invalid GitHub project link');
}

export function repoReferenceFromUrl(rawUrl: string): GithubReference {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { type: 'skip' };
  }
  if (url.hostname !== 'gitlab.com') return githubReferenceFromUrl(rawUrl);
  if (url.protocol !== 'https:' || url.port || url.username || url.password)
    throw new RefreshError('Invalid GitLab project link');
  try {
    const path = url.pathname
      .split('/-/')[0]
      .replace(/^\//, '')
      .replace(/\/$/, '')
      .split('/')
      .map(decodeURIComponent);
    if (path.some((part) => part.includes('/'))) throw new Error();
    const project = path.join('/').replace(/\.git$/i, '');
    if (GITLAB_PROJECT_PATH.test(project))
      return { type: 'repo', repo: GITLAB_REPO_PREFIX + project };
  } catch {
    // Malformed project links must be corrected at the catalog source.
  }
  throw new RefreshError('Invalid GitLab project link');
}

function projectLinks(project: ShowcaseProject): string[] {
  return [
    project.link,
    ...(project.links ?? []).map((link) => link.link),
    ...(project.extraLinks ?? []).map((link) => link.link),
  ].filter((link): link is string => Boolean(link));
}

export async function buildRepoGroupsFromProjects(
  projects: ShowcaseProject[],
  listOwnerRepos: GithubOwnerRepoLister,
  options: BuildOptions = {},
): Promise<RepoGroupConfig> {
  const groups = new Map<string, Set<string>>();
  const seenGroups = new Set<string>();
  let skippedLinkCount = 0;
  let gitlabLinkCount = 0;
  const ownerCache = new Map<string, string[]>();

  function addRepo(group: string, repo: string) {
    const bucket = groups.get(group) ?? new Set<string>();
    bucket.add(repo);
    groups.set(group, bucket);
  }

  async function addOwner(owner: string, group: string) {
    const key = owner.toLowerCase();
    try {
      const repos = ownerCache.get(key) ?? (await listOwnerRepos(owner));
      if (!repos.length) throw new RefreshError('Required owner has no eligible repositories');
      ownerCache.set(key, repos);
      for (const repo of repos) addRepo(group, repo);
    } catch (error) {
      throw new RefreshError(`Owner #${ownerCache.size + 1}: ${failureReason(error)}`);
    }
  }

  for (const [index, project] of projects.entries()) {
    const cohort = project.cohort ?? 'unknown';
    seenGroups.add(cohort);
    for (const rawLink of projectLinks(project)) {
      try {
        const ref = repoReferenceFromUrl(rawLink);
        if (ref.type === 'repo') {
          addRepo(cohort, ref.repo);
          if (ref.repo.startsWith(GITLAB_REPO_PREFIX)) gitlabLinkCount++;
        } else if (ref.type === 'owner') await addOwner(ref.owner, cohort);
        else skippedLinkCount++;
      } catch (error) {
        throw new RefreshError(`Catalog record #${index + 1}: ${failureReason(error)}`);
      }
    }
  }

  if (options.source === DEFAULT_PROJECTS_JSON_URL) {
    const missing = [
      ...REQUIRED_COHORTS.filter((group) => !groups.has(group)),
      ...REQUIRED_OWNERS.filter((owner) => !ownerCache.has(owner.toLowerCase())),
    ];
    if (missing.length)
      throw new RefreshError(
        `Default catalog missing repository targets for ${missing.join(', ')}`,
      );
  }
  if (!groups.size) throw new RefreshError('Catalog contains no repository projects');
  for (const owner of options.additionalOwners ?? []) {
    seenGroups.add(owner);
    await addOwner(owner, owner);
  }

  const sortedGroups = Object.fromEntries(
    [...groups.entries()]
      .map(([group, repos]) => [group, [...repos].sort(compareIds)] as const)
      .filter(([, repos]) => repos.length > 0)
      .sort(([a], [b]) => compareIds(a, b)),
  );
  const allRepos = new Set<string>();
  for (const repos of Object.values(sortedGroups)) {
    for (const repo of repos) allRepos.add(repo);
  }

  return {
    repos: [...allRepos].sort(compareIds),
    groups: sortedGroups,
    emptyGroups: [...seenGroups].filter((group) => !sortedGroups[group]).sort(compareIds),
    skippedLinkCount,
    gitlabLinkCount,
    source: options.source ?? 'inline',
    projectCount: projects.length,
    ownerCount: ownerCache.size,
  };
}

async function readProjectsSource(
  source: string,
  signal: AbortSignal,
  takeRequest?: () => void,
): Promise<string> {
  if (/^https?:\/\//i.test(source)) {
    signal.throwIfAborted();
    takeRequest?.();
    const res = await fetch(source, { redirect: 'error', signal });
    if (!res.ok) throw new RefreshError(`Catalog HTTP ${res.status}`);
    return await res.text();
  }
  return await readFile(source, { encoding: 'utf8', signal });
}

export async function loadShowcaseProjects(
  source?: string,
  run?: AbortSignal,
  takeRequest?: () => void,
): Promise<{
  source: string;
  projects: ShowcaseProject[];
}> {
  const resolvedSource = source ?? process.env.SOVENG_PROJECTS_JSON ?? DEFAULT_PROJECTS_JSON_URL;
  const label =
    resolvedSource === DEFAULT_PROJECTS_JSON_URL
      ? DEFAULT_PROJECTS_JSON_URL
      : /^https?:\/\//i.test(resolvedSource)
        ? 'remote'
        : 'local';
  const signal = requestSignal(run);
  try {
    const raw = await readProjectsSource(resolvedSource, signal, takeRequest);
    const result = ShowcaseProjectsSchema.safeParse(JSON.parse(raw));
    if (!result.success) {
      const index = result.error.issues[0].path[0];
      if (typeof index === 'number') throw new RefreshError(`Invalid catalog record #${index + 1}`);
      throw new RefreshError('Invalid or empty catalog');
    }
    return { source: label, projects: result.data };
  } catch (error) {
    if (signal.aborted) throw new RefreshError('Catalog request cancelled or timed out');
    if (error instanceof RefreshError) throw error;
    throw new RefreshError(`Cannot read or parse ${label} catalog`);
  }
}

export async function loadRepoConfig(
  options: LoadRepoConfigOptions = {},
): Promise<RepoGroupConfig> {
  const signal = options.signal ?? AbortSignal.timeout(10 * 60_000);
  const takeRequest = options.takeRequest ?? requestBudget();
  const loaded = await loadShowcaseProjects(options.projectsSource, signal, takeRequest);
  return await buildRepoGroupsFromProjects(
    loaded.projects,
    options.listOwnerRepos ?? ((owner) => listPublicOwnerRepos(owner, { signal, takeRequest })),
    {
      additionalOwners: options.additionalOwners ?? ['soveng'],
      source: loaded.source,
    },
  );
}

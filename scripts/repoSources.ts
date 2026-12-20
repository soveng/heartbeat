import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { RefreshError, requestSignal } from './refreshError';
import { listPublicOwnerRepos } from './github';

export const DEFAULT_PROJECTS_JSON_URL =
  'https://raw.githubusercontent.com/soveng/website/master/content/projects.json';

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
  | { type: 'skip'; reason: string };

export type SkippedProjectLink = {
  cohort: string;
  project: string;
  url: string;
  reason: string;
};

export type RepoGroupConfig = {
  repos: string[];
  groups: Record<string, string[]>;
  emptyGroups: string[];
  skipped: SkippedProjectLink[];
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
    return { type: 'skip', reason: 'invalid_url' };
  }

  if (!githubHostname(url.hostname)) return { type: 'skip', reason: 'not_github' };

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
  const skipped: SkippedProjectLink[] = [];
  const ownerCache = new Map<string, string[]>();

  function addRepo(group: string, repo: string) {
    const bucket = groups.get(group) ?? new Set<string>();
    bucket.add(repo);
    groups.set(group, bucket);
  }

  async function addOwner(owner: string, group: string) {
    const key = owner.toLowerCase();
    const repos = ownerCache.get(key) ?? (await listOwnerRepos(owner));
    if (repos.length === 0) throw new RefreshError('Required owner has no eligible repositories');
    ownerCache.set(key, repos);
    for (const repo of repos) addRepo(group, repo);
  }

  for (const project of projects) {
    const cohort = project.cohort ?? 'unknown';
    seenGroups.add(cohort);
    for (const rawLink of projectLinks(project)) {
      const ref = githubReferenceFromUrl(rawLink);
      if (ref.type === 'repo') {
        addRepo(cohort, ref.repo);
      } else if (ref.type === 'owner') {
        await addOwner(ref.owner, cohort);
      } else {
        skipped.push({ cohort, project: project.name, url: rawLink, reason: ref.reason });
      }
    }
  }

  if (!groups.size) throw new RefreshError('Catalog contains no GitHub projects');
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
    skipped,
    source: options.source ?? 'inline',
    projectCount: projects.length,
    ownerCount: ownerCache.size,
  };
}

async function readProjectsSource(source: string, signal: AbortSignal): Promise<string> {
  if (/^https?:\/\//i.test(source)) {
    const res = await fetch(source, { redirect: 'error', signal });
    if (!res.ok) throw new RefreshError(`Catalog HTTP ${res.status}`);
    return await res.text();
  }
  return await readFile(source, { encoding: 'utf8', signal });
}

export async function loadShowcaseProjects(
  source?: string,
  run?: AbortSignal,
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
    const raw = await readProjectsSource(resolvedSource, signal);
    return {
      source: label,
      projects: ShowcaseProjectsSchema.parse(JSON.parse(raw)),
    };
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
  const loaded = await loadShowcaseProjects(options.projectsSource, signal);
  return await buildRepoGroupsFromProjects(
    loaded.projects,
    options.listOwnerRepos ?? ((owner) => listPublicOwnerRepos(owner, { signal })),
    {
      additionalOwners: options.additionalOwners ?? ['soveng'],
      source: loaded.source,
    },
  );
}

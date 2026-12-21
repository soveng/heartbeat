import { z } from 'zod';
import { EventSchema, GITLAB_PROJECT_PATH, GITLAB_REPO_PREFIX } from '../src/types';
import type { Connection, FetchedActivity, RepoFetchLimits } from './events';
import { failureReason, RefreshError, requestSignal, StopRefresh } from './refreshError';

const API = 'https://gitlab.com/api/v4/projects/';
const time = EventSchema.shape.timestamp;
const user = z.object({ username: z.string().min(1) }).nullable();
const login = (author: z.infer<typeof user>) => author && { login: author.username };

const Project = z.object({
  id: z.int().positive(),
  path_with_namespace: z.string().regex(GITLAB_PROJECT_PATH),
  visibility: z.literal('public'),
  empty_repo: z.boolean().optional(),
});

const Commit = z.object({
  id: z.string().regex(/^[a-f0-9]{40}$/i),
  short_id: z.string().regex(/^[a-f0-9]{1,40}$/i),
  title: z.string(),
  author_name: z.string(),
  committed_date: time,
});

const Issue = z
  .object({
    iid: z.int().positive(),
    title: z.string(),
    created_at: time,
    closed_at: z.nullable(time),
    state: z.enum(['opened', 'closed']),
    confidential: z.literal(false),
    author: user,
  })
  .refine((issue) => issue.state !== 'closed' || issue.closed_at !== null);

const MergeRequest = z
  .object({
    iid: z.int().positive(),
    title: z.string(),
    created_at: time,
    closed_at: z.nullable(time),
    merged_at: z.nullable(time),
    state: z.enum(['opened', 'closed', 'merged', 'locked']),
    author: user,
    merge_user: user.optional(),
    merged_by: user.optional(),
  })
  .refine((mr) => mr.state !== 'closed' || mr.closed_at !== null);

const Release = z.object({
  tag_name: z
    .string()
    .min(1)
    .refine((tag) => tag !== '.' && tag !== '..'),
  name: z.string().nullable(),
  released_at: time,
  author: user,
});

type Requests = { signal?: AbortSignal; takeRequest?: () => void };

async function gitlabJson(
  url: string,
  label: string,
  options: Requests,
  projectLookup = false,
): Promise<{ data?: unknown; hasNext?: boolean; movedTo?: string } | null> {
  const signal = requestSignal(options.signal);
  try {
    signal.throwIfAborted();
    options.takeRequest?.();
    const response = await fetch(url, {
      redirect: projectLookup ? 'manual' : 'error',
      signal,
      headers: { accept: 'application/json' },
    });
    if (
      response.status === 429 ||
      response.headers.has('retry-after') ||
      response.headers.get('ratelimit-remaining') === '0'
    )
      throw new StopRefresh('Rate limit');
    if (projectLookup && response.status === 404) return null;
    if (projectLookup && (response.status === 301 || response.status === 308)) {
      const location = response.headers.get('location') ?? '';
      const match = /^(?:https:\/\/gitlab\.com)?\/api\/v4\/projects\/([1-9][0-9]*)$/.exec(location);
      if (!match || match[0] !== location) throw new RefreshError('Invalid project redirect');
      return { movedTo: match[1] };
    }
    if (response.status === 401 || response.status === 403)
      throw new StopRefresh(`HTTP ${response.status}`);
    if (!response.ok) throw new RefreshError(`HTTP ${response.status}`);
    const next = response.headers.get('x-next-page');
    const nextLink = /;\s*rel="?next"?(?:[,;\s]|$)/i.test(response.headers.get('link') ?? '');
    return {
      data: (await response.json()) as unknown,
      hasNext: nextLink || (next === null ? undefined : next !== ''),
    };
  } catch (error) {
    if (signal.aborted) throw new StopRefresh(`GitLab ${label}: Request cancelled or timed out`);
    const Failure = error instanceof StopRefresh ? StopRefresh : RefreshError;
    throw new Failure(`GitLab ${label}: ${failureReason(error)}`);
  }
}

export async function fetchGitLabActivity(
  requested: string,
  limits: RepoFetchLimits,
  options: Requests = {},
): Promise<FetchedActivity | null> {
  const path = requested.slice(GITLAB_REPO_PREFIX.length);
  if (!requested.startsWith(GITLAB_REPO_PREFIX) || !GITLAB_PROJECT_PATH.test(path))
    throw new RefreshError('Invalid GitLab repository name');
  const metadata = await gitlabJson(API + encodeURIComponent(path), 'project', options, true);
  if (!metadata) return null;
  const movedTo = metadata.movedTo;
  const resolved = movedTo ? await gitlabJson(API + movedTo, 'project', options) : metadata;
  const project = Project.safeParse(resolved?.data);
  if (!project.success || (movedTo && String(project.data.id) !== movedTo))
    throw new RefreshError('Expected valid public GitLab project');
  const base = API + project.data.id;
  const repo = GITLAB_REPO_PREFIX + project.data.path_with_namespace;
  const web = `https://${repo}/-/`;
  const capped: Connection[] = [];

  async function page<T extends z.ZodType>(
    key: Connection,
    endpoint: string,
    limit: number,
    schema: T,
    query: Record<string, string> = {},
  ) {
    const params = new URLSearchParams({ per_page: String(limit), ...query });
    const result = await gitlabJson(`${base}/${endpoint}?${params}`, endpoint, options);
    const batch = z.array(schema).max(limit).safeParse(result?.data);
    if (!batch.success) throw new RefreshError(`GitLab ${endpoint}: Invalid activity`);
    // GitLab.com can omit pagination headers. A full page may be truncated.
    if (result?.hasNext ?? batch.data.length === limit) capped.push(key);
    return batch.data;
  }

  const recent = { scope: 'all', state: 'all', order_by: 'updated_at', sort: 'desc' };
  const commits = project.data.empty_repo
    ? []
    : await page('commits', 'repository/commits', limits.commits, Commit);
  const mergeRequests = await page(
    'pullRequests',
    'merge_requests',
    limits.prs,
    MergeRequest,
    recent,
  );
  for (const [index, mr] of mergeRequests.entries()) {
    if (mr.state !== 'merged' || mr.merged_at !== null) continue;
    const result = await gitlabJson(
      `${base}/merge_requests/${mr.iid}`,
      'merge request detail',
      options,
    );
    const detail = MergeRequest.safeParse(result?.data);
    if (
      !detail.success ||
      detail.data.iid !== mr.iid ||
      detail.data.state !== 'merged' ||
      detail.data.merged_at === null
    )
      throw new RefreshError('GitLab merge request detail: Invalid activity');
    mergeRequests[index] = detail.data;
  }
  const issues = await page('issues', 'issues', limits.issues, Issue, {
    ...recent,
    confidential: 'false',
  });
  const releases = await page('releases', 'releases', limits.releases, Release, {
    order_by: 'released_at',
    sort: 'desc',
  });

  return {
    repo,
    capped,
    commits: commits.map((commit) => ({
      oid: commit.id,
      abbreviatedOid: commit.short_id,
      committedDate: commit.committed_date,
      messageHeadline: commit.title,
      author: { user: null, name: commit.author_name },
      url: web + 'commit/' + commit.id,
    })),
    pullRequests: mergeRequests.map((mr) => ({
      number: mr.iid,
      title: mr.title,
      createdAt: mr.created_at,
      closedAt: mr.state === 'closed' ? mr.closed_at : null,
      mergedAt: mr.state === 'merged' ? mr.merged_at : null,
      merged: mr.state === 'merged',
      mergedBy: login(mr.merge_user ?? mr.merged_by ?? null) ?? { login: 'unknown' },
      author: login(mr.author),
      url: web + 'merge_requests/' + mr.iid,
    })),
    issues: issues.map((issue) => ({
      number: issue.iid,
      title: issue.title,
      createdAt: issue.created_at,
      closedAt: issue.state === 'closed' ? issue.closed_at : null,
      author: login(issue.author),
      url: web + 'issues/' + issue.iid,
    })),
    releases: releases.map((release) => ({
      tagName: release.tag_name,
      name: release.name,
      publishedAt: release.released_at,
      isDraft: false,
      author: login(release.author),
      url: web + 'releases/' + encodeURIComponent(release.tag_name),
    })),
  };
}

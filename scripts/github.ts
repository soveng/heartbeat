import { failureReason, RefreshError, requestSignal, StopRefresh } from './refreshError';
import { z } from 'zod';
import {
  CommitSchema,
  type GitHubRepoActivity,
  IssueSchema,
  PrSchema,
  ReleaseSchema,
} from './events';

const repoName = z.string().regex(/^[a-z0-9-]+\/[a-z0-9._-]+$/i);
const GithubRepoListSchema = z.array(
  z.object({
    full_name: repoName,
    archived: z.boolean(),
    private: z.boolean(),
    visibility: z.enum(['public', 'private', 'internal']),
  }),
);

type GitHubOptions = {
  token?: string;
  signal?: AbortSignal;
};

export function githubToken(env: Record<string, string | undefined> = process.env) {
  return env.GITHUB_TOKEN?.trim() || env.GH_TOKEN?.trim();
}

async function githubJson(
  url: string,
  { token = githubToken(), signal: run }: GitHubOptions,
  body?: string,
): Promise<{ data: unknown; hasNext: boolean } | undefined> {
  const signal = requestSignal(run);
  try {
    signal.throwIfAborted();
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      body,
      signal,
      redirect: 'error',
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'soveng-heartbeat',
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
    const retry = response.headers.get('retry-after');
    const reset = response.headers.get('x-ratelimit-reset');
    if (
      response.status === 429 ||
      retry !== null ||
      response.headers.get('x-ratelimit-remaining') === '0'
    ) {
      const when =
        retry && /^\d{1,10}$/.test(retry)
          ? ' retry after ' + retry + 's'
          : reset && /^\d{1,10}$/.test(reset)
            ? ' reset at epoch ' + reset
            : '';
      throw new StopRefresh('GitHub rate limit' + when);
    }
    // Only a missing first REST page permits the org-to-user fallback.
    if (!body && response.status === 404) return undefined;
    if (response.status === 401 || response.status === 403)
      throw new StopRefresh(`GitHub HTTP ${response.status}`);
    if (!response.ok) throw new RefreshError(`GitHub HTTP ${response.status}`);
    return {
      data: await response.json(),
      hasNext: /;\s*rel="?next"?(?:[,;\s]|$)/i.test(response.headers.get('link') ?? ''),
    };
  } catch (error) {
    if (signal.aborted) throw new StopRefresh('GitHub request cancelled or timed out');
    if (error instanceof RefreshError) throw error;
    throw new RefreshError('GitHub request failed');
  }
}

async function fetchOwnerReposFromEndpoint(
  endpoint: 'orgs' | 'users',
  owner: string,
  options: GitHubOptions,
): Promise<string[] | null> {
  const repos: string[] = [];
  for (let page = 1; ; page += 1) {
    const url = `https://api.github.com/${endpoint}/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}`;
    try {
      const response = await githubJson(url, options);
      if (!response) {
        if (page === 1) return null;
        throw new RefreshError('Required owner page not found');
      }
      const batch = GithubRepoListSchema.safeParse(response.data);
      if (!batch.success) throw new RefreshError('Invalid owner repositories');
      for (const repo of batch.data) {
        if (!repo.private && repo.visibility === 'public' && !repo.archived)
          repos.push(repo.full_name);
      }
      // Always construct the next page here. Never send credentials to a Link target.
      if (batch.data.length < 100 && !response.hasNext) break;
    } catch (error) {
      const Failure = error instanceof StopRefresh ? StopRefresh : RefreshError;
      throw new Failure(`${endpoint} page ${page}: ${failureReason(error)}`);
    }
  }
  return repos;
}

export async function listPublicOwnerRepos(
  owner: string,
  options: GitHubOptions = {},
): Promise<string[]> {
  const orgRepos = await fetchOwnerReposFromEndpoint('orgs', owner, options);
  const repos = orgRepos ?? (await fetchOwnerReposFromEndpoint('users', owner, options));
  if (!repos) throw new RefreshError('users page 1: Required GitHub owner not found');
  return [...new Set(repos)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

function connection<T extends z.ZodType>(schema: T) {
  return z.object({ nodes: z.array(schema), pageInfo: z.object({ hasNextPage: z.boolean() }) });
}

const GraphqlResult = z.object({
  errors: z.array(z.object({ type: z.string().optional() })).optional(),
  data: z.unknown().optional(),
});

const RepoQueryResult = z.object({
  repository: z
    .object({
      nameWithOwner: repoName,
      visibility: z.literal('PUBLIC'),
      defaultBranchRef: z
        .object({
          target: z.object({ history: connection(CommitSchema) }),
        })
        .nullable(),
      pullRequests: connection(PrSchema),
      issues: connection(IssueSchema),
      releases: connection(ReleaseSchema),
    })
    .nullable(),
});

const CONNECTIONS = ['commits', 'pullRequests', 'issues', 'releases'] as const;
export type Connection = (typeof CONNECTIONS)[number];
export type FetchedActivity = GitHubRepoActivity & { capped: Connection[] };

export type RepoFetchLimits = {
  commits: number;
  prs: number;
  issues: number;
  releases: number;
};

const REPO_QUERY = /* GraphQL */ `
  query Repo(
    $owner: String!
    $name: String!
    $commits: Int!
    $prs: Int!
    $issues: Int!
    $releases: Int!
  ) {
    repository(owner: $owner, name: $name) {
      nameWithOwner
      visibility
      defaultBranchRef {
        target {
          ... on Commit {
            history(first: $commits) {
              pageInfo {
                hasNextPage
              }
              nodes {
                oid
                abbreviatedOid
                committedDate
                messageHeadline
                url
                author {
                  name
                  user {
                    login
                  }
                }
              }
            }
          }
        }
      }
      pullRequests(first: $prs, orderBy: { field: UPDATED_AT, direction: DESC }) {
        pageInfo {
          hasNextPage
        }
        nodes {
          number
          title
          url
          createdAt
          mergedAt
          closedAt
          merged
          author {
            login
          }
          mergedBy {
            login
          }
        }
      }
      issues(first: $issues, orderBy: { field: UPDATED_AT, direction: DESC }) {
        pageInfo {
          hasNextPage
        }
        nodes {
          number
          title
          url
          createdAt
          closedAt
          author {
            login
          }
        }
      }
      releases(first: $releases, orderBy: { field: CREATED_AT, direction: DESC }) {
        pageInfo {
          hasNextPage
        }
        nodes {
          tagName
          name
          url
          publishedAt
          isDraft
          author {
            login
          }
        }
      }
    }
  }
`;

export async function fetchRepoActivity(
  token: string,
  repoName: string,
  limits: RepoFetchLimits,
  signal?: AbortSignal,
): Promise<FetchedActivity | null> {
  const [owner, name] = repoName.split('/');
  const body = JSON.stringify({ query: REPO_QUERY, variables: { owner, name, ...limits } });
  const response = await githubJson('https://api.github.com/graphql', { token, signal }, body);
  const envelope = GraphqlResult.safeParse(response?.data);
  if (!envelope.success) throw new RefreshError('Invalid GitHub GraphQL response');
  const result = envelope.data;
  if (result.errors) {
    if (result.errors.some((error) => error.type === 'RATE_LIMITED'))
      throw new StopRefresh('GitHub rate limit');
    throw new RefreshError('GitHub GraphQL error');
  }
  const parsed = RepoQueryResult.safeParse(result.data);
  if (!parsed.success) throw new RefreshError('Expected valid public repository activity');
  const repo = parsed.data.repository;
  if (!repo) return null;
  const commits = repo.defaultBranchRef?.target.history;
  const connections = { ...repo, commits };
  return {
    repo: repo.nameWithOwner,
    capped: CONNECTIONS.filter((key) => connections[key]?.pageInfo.hasNextPage),
    commits: commits?.nodes ?? [],
    pullRequests: repo.pullRequests.nodes,
    issues: repo.issues.nodes,
    releases: repo.releases.nodes,
  };
}

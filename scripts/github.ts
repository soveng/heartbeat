import { RefreshError, requestSignal, StopRefresh } from './refreshError';
import { z } from 'zod';
import { graphql, GraphqlResponseError } from '@octokit/graphql';
import {
  CommitSchema,
  type GitHubRepoActivity,
  IssueSchema,
  PrSchema,
  ReleaseSchema,
} from './events';

const repoName = z.string().regex(/^[a-z0-9-]+\/[a-z0-9._-]+$/i);
const GithubRepoSchema = z.object({
  full_name: repoName,
  archived: z.boolean(),
  private: z.boolean(),
  visibility: z.enum(['public', 'private', 'internal']),
});

const GithubRepoListSchema = z.array(GithubRepoSchema);

type ListOwnerReposOptions = {
  token?: string;
  signal?: AbortSignal;
};

function githubHeaders(token: string | undefined): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    'user-agent': 'soveng-heartbeat',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function githubFetch(url: string, init: RequestInit) {
  const response = await fetch(url, { ...init, redirect: 'error' });
  const retry = response.headers.get('retry-after');
  const reset = response.headers.get('x-ratelimit-reset');
  if (
    response.status === 429 ||
    retry !== null ||
    response.headers.get('x-ratelimit-remaining') === '0'
  ) {
    const when =
      retry && /^\d+$/.test(retry)
        ? ' retry after ' + retry + 's'
        : reset && /^\d+$/.test(reset)
          ? ' reset at epoch ' + reset
          : '';
    throw new StopRefresh('GitHub rate limit' + when);
  }
  return response;
}

async function fetchOwnerReposFromEndpoint(
  endpoint: 'orgs' | 'users',
  owner: string,
  options: ListOwnerReposOptions,
): Promise<string[] | null> {
  const token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const repos: string[] = [];
  for (let page = 1; ; page += 1) {
    const url = `https://api.github.com/${endpoint}/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}`;
    const signal = requestSignal(options.signal);
    signal.throwIfAborted();
    const res = await githubFetch(url, { headers: githubHeaders(token), signal });
    if (res.status === 404 && page === 1) return null;
    if (!res.ok) {
      throw new RefreshError(`Owner page ${page} HTTP ${res.status}`);
    }

    const batch = GithubRepoListSchema.parse(await res.json());
    for (const repo of batch) {
      if (!repo.private && repo.visibility === 'public' && !repo.archived)
        repos.push(repo.full_name);
    }
    if (batch.length < 100) break;
  }
  return repos;
}

export async function listPublicOwnerRepos(
  owner: string,
  options: ListOwnerReposOptions = {},
): Promise<string[]> {
  const orgRepos = await fetchOwnerReposFromEndpoint('orgs', owner, options);
  const repos = orgRepos ?? (await fetchOwnerReposFromEndpoint('users', owner, options));
  if (!repos) throw new RefreshError('Required GitHub owner not found');
  return [...new Set(repos)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

function connection<T extends z.ZodType>(schema: T) {
  return z.object({ nodes: z.array(schema), pageInfo: z.object({ hasNextPage: z.boolean() }) });
}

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
  run?: AbortSignal,
): Promise<FetchedActivity | null> {
  const [owner, name] = repoName.split('/');
  const signal = requestSignal(run);
  let data: unknown;
  try {
    signal.throwIfAborted();
    data = await graphql(REPO_QUERY, {
      headers: githubHeaders(token),
      request: { fetch: githubFetch, signal, log: { warn() {} } },
      owner,
      name,
      commits: limits.commits,
      prs: limits.prs,
      issues: limits.issues,
      releases: limits.releases,
    });
  } catch (error) {
    if (signal.aborted) throw new StopRefresh('GitHub request cancelled or timed out');
    if (error instanceof Error && error.cause instanceof StopRefresh) throw error.cause;
    if (
      error instanceof GraphqlResponseError &&
      error.errors?.some((e) => e.type === 'RATE_LIMITED')
    )
      throw new StopRefresh('GitHub rate limit');
    throw new RefreshError('GitHub activity request failed');
  }
  const parsed = RepoQueryResult.safeParse(data);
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

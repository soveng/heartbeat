import { RefreshError } from './refreshError';
import { z } from 'zod';
import { graphql } from '@octokit/graphql';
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
  apiBase?: string;
};

function githubHeaders(token: string | undefined): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    'user-agent': 'soveng-heartbeat',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function fetchOwnerReposFromEndpoint(
  apiBase: string,
  endpoint: 'orgs' | 'users',
  owner: string,
  token: string | undefined,
): Promise<string[] | null> {
  const repos: string[] = [];
  for (let page = 1; ; page += 1) {
    const url = `${apiBase}/${endpoint}/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}`;
    const res = await fetch(url, { headers: githubHeaders(token), redirect: 'error' });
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
  const token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const apiBase = options.apiBase ?? 'https://api.github.com';
  const orgRepos = await fetchOwnerReposFromEndpoint(apiBase, 'orgs', owner, token);
  const repos = orgRepos ?? (await fetchOwnerReposFromEndpoint(apiBase, 'users', owner, token));
  if (!repos) throw new RefreshError('Required GitHub owner not found');
  return [...new Set(repos)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

function connection<T extends z.ZodType>(schema: T) {
  return z.object({ nodes: z.array(schema) });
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
): Promise<GitHubRepoActivity | null> {
  const [owner, name] = repoName.split('/');
  const data = await graphql(REPO_QUERY, {
    headers: githubHeaders(token),
    request: { redirect: 'error', log: { warn() {} } },
    owner,
    name,
    commits: limits.commits,
    prs: limits.prs,
    issues: limits.issues,
    releases: limits.releases,
  });
  const parsed = RepoQueryResult.safeParse(data);
  if (!parsed.success) throw new RefreshError('Expected valid public repository activity');
  const repo = parsed.data.repository;
  if (!repo) return null;
  return {
    repo: repoName,
    commits: repo.defaultBranchRef?.target.history.nodes ?? [],
    pullRequests: repo.pullRequests.nodes,
    issues: repo.issues.nodes,
    releases: repo.releases.nodes,
  };
}

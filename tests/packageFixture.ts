// Bun preloads this file only in disposable deploy-build copies.
import { setSystemTime } from 'bun:test';
import { appendFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const time = process.env.SNAPSHOT_TIME;
if (!time) throw new Error('Fixture clock required');
setSystemTime(new Date(time));

function reply(label: string, value: unknown) {
  appendFileSync('requests.log', label + '\n');
  return Response.json(value);
}

const owners = ['totemize', 'beacon21m', 'Routstr'];
// Keep the expected selection and limits independent of the production query.
const selections = [
  'repository(owner: $owner, name: $name) { nameWithOwner visibility defaultBranchRef { target { ... on Commit {',
  'history(first: $commits) { pageInfo { hasNextPage } nodes { oid abbreviatedOid committedDate messageHeadline url author { name user { login } } } }',
  'pullRequests(first: $prs, orderBy: { field: UPDATED_AT, direction: DESC }) { pageInfo { hasNextPage } nodes { number title url createdAt mergedAt closedAt merged author { login } mergedBy { login } } }',
  'issues(first: $issues, orderBy: { field: UPDATED_AT, direction: DESC }) { pageInfo { hasNextPage } nodes { number title url createdAt closedAt author { login } } }',
  'releases(first: $releases, orderBy: { field: CREATED_AT, direction: DESC }) { pageInfo { hasNextPage } nodes { tagName name url publishedAt isDraft author { login } } }',
];

async function fixture(input: Parameters<typeof fetch>[0], init?: RequestInit) {
  const request = new Request(input, init);
  const auth = request.headers.get('authorization');
  if (
    request.method === 'GET' &&
    !auth &&
    request.url === 'https://raw.githubusercontent.com/soveng/website/master/content/projects.json'
  ) {
    return reply(
      'catalog',
      Array.from({ length: 8 }, (_, i) => ({
        name: 'Project ' + i,
        link: 'https://github.com/' + (owners[i] ?? 'example/one'),
        cohort: 'SEC-0' + (i + 1),
      })),
    );
  }
  if (auth?.includes('offline-token-marker')) {
    const org = [...owners, 'soveng'].find(
      (owner) => request.url === `https://api.github.com/orgs/${owner}/repos?per_page=100&page=1`,
    );
    if (request.method === 'GET' && org) {
      return reply(org, [
        {
          full_name: org === 'soveng' ? 'soveng/two' : org + '/demo',
          archived: false,
          private: false,
          visibility: 'public',
        },
      ]);
    }
    if (request.method === 'POST' && request.url === 'https://api.github.com/graphql') {
      const { query, variables } = await request.json();
      const { owner, name, ...limits } = variables;
      const selection = query.replace(/\s+/g, ' ');
      for (const part of selections) {
        if (!selection.includes(part)) return reply('Missing GraphQL selection ' + part, {});
      }
      if (!isDeepStrictEqual(limits, { commits: 100, prs: 50, issues: 50, releases: 20 }))
        return reply('Unexpected GraphQL limits', {});
      const repo = owner + '/' + name;
      if (
        repo === 'example/one' ||
        repo === 'soveng/two' ||
        (owners.includes(owner) && name === 'demo')
      ) {
        if (process.env.MISSING && name === 'two')
          return reply(repo, { data: { repository: null } });
        const empty = { nodes: [], pageInfo: { hasNextPage: false } };
        const commit = {
          oid: name,
          abbreviatedOid: name,
          committedDate: new Date(Date.now() - (name === 'one' ? 1000 : 2000)).toISOString(),
          messageHeadline: 'example',
          url: 'https://github.com/' + repo + '/commit/' + name,
          author: null,
        };
        return reply(repo, {
          data: {
            repository: {
              nameWithOwner: repo,
              visibility: 'PUBLIC',
              defaultBranchRef: {
                target: { history: { ...empty, nodes: name === 'demo' ? [] : [commit] } },
              },
              pullRequests: empty,
              issues: empty,
              releases: empty,
            },
          },
        });
      }
    }
  }
  appendFileSync('requests.log', 'unexpected\n');
  throw new Error('Unexpected request');
}

globalThis.fetch = Object.assign(fixture, {
  preconnect() {
    throw new Error('Unexpected preconnect');
  },
});

// Bun preloads this file only in disposable deploy-build copies.
import { setSystemTime } from 'bun:test';
import { appendFileSync } from 'node:fs';

const time = process.env.SNAPSHOT_TIME;
if (!time) throw new Error('Fixture clock required');
setSystemTime(new Date(time));

function reply(label: string, value: unknown) {
  appendFileSync('requests.log', label + '\n');
  return Response.json(value);
}

async function fixture(input: Parameters<typeof fetch>[0], init?: RequestInit) {
  const request = new Request(input, init);
  const auth = request.headers.get('authorization');
  if (
    request.method === 'GET' &&
    !auth &&
    request.url === 'https://raw.githubusercontent.com/soveng/website/master/content/projects.json'
  ) {
    return reply('catalog', [
      { name: 'one', link: 'https://github.com/example/one', cohort: 'SEC-08' },
    ]);
  }
  if (auth?.includes('offline-token-marker')) {
    if (
      request.method === 'GET' &&
      request.url === 'https://api.github.com/orgs/soveng/repos?per_page=100&page=1'
    ) {
      return reply('owner', [
        { full_name: 'soveng/two', archived: false, private: false, visibility: 'public' },
      ]);
    }
    if (request.method === 'POST' && request.url === 'https://api.github.com/graphql') {
      const {
        variables: { owner, name },
      } = await request.json();
      const repo = owner + '/' + name;
      if (repo === 'example/one' || repo === 'soveng/two') {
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
              defaultBranchRef: { target: { history: { ...empty, nodes: [commit] } } },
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

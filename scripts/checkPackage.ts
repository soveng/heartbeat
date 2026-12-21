import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { CurrentDatasetSchema } from '../src/types';

const temp = mkdtempSync(resolve(tmpdir(), 'heartbeat-package-'));
const start = Date.now() - 60_000;
const env = { PATH: process.env.PATH, TMPDIR: temp };
const feed = '/data/events-v2.json';
const compatibilityFeed = '/data/events.json';

// Apply the project's _headers rules relative to the simulated Pages mount.
async function smoke(
  { dist, base, contents, compatibleContents }: ReturnType<typeof build>,
  previous?: string,
) {
  let served = false;
  let servedCompatibility = false;
  let entry: string | undefined;
  const rules = readFileSync(dist + '/_headers', 'utf8')
    .trim()
    .split(/\n\n/);
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (!path.startsWith(base) || request.method !== 'GET')
        return new Response(null, { status: 404 });
      const route = path.slice(base.length - 1);
      const file = Bun.file(dist + (route === '/' ? '/index.html' : route));
      if (!(await file.exists())) return new Response(null, { status: 404 });
      if (route.endsWith('.js')) entry ??= dist + route;
      if (route === feed) {
        assert.equal(await file.text(), contents);
        served = true;
      }
      if (route === compatibilityFeed) {
        assert.equal(await file.text(), compatibleContents);
        servedCompatibility = true;
      }
      const headers = new Headers();
      for (const rule of rules) {
        const [pattern, ...lines] = rule.split('\n');
        if (!new Bun.Glob(pattern.replace('/*', '/**')).match(route)) continue;
        for (const line of lines) {
          const [name, value] = line.trim().split(': ');
          headers.set(name, value);
        }
      }
      return new Response(file, { headers });
    },
  });
  try {
    const args = previous ? ['--after=' + previous] : [];
    const cli = Bun.spawn(
      ['bun', 'run', 'hosted:smoke', new URL(base, server.url).href, '--strict-headers', ...args],
      { env, stdout: 'inherit', stderr: 'inherit' },
    );
    assert.equal(await cli.exited, 0, 'Strict smoke failed');
    assert(served, 'Smoke missed the feed');
    assert(servedCompatibility, 'Smoke missed the GitHub compatibility feed');

    assert(entry, 'Smoke missed client module');
    served = false;
    const client = Bun.spawn(
      ['bun', 'tests/mountedClient.ts', entry, new URL(base, server.url).href],
      { env, stdout: 'pipe', stderr: 'inherit' },
    );
    assert.equal(await client.exited, 0, 'Built client did not load at ' + base);
    const url = new URL((await new Response(client.stdout).text()).trim());
    assert.equal(url.origin, server.url.origin, 'Unexpected client origin');
    assert.equal(url.pathname, base + feed.slice(1), 'Unexpected client feed path');
    const response = await fetch(url);
    assert.equal(response.status, 200, 'Client GET ' + url.pathname + ' at ' + base);
    assert.equal(await response.text(), contents);
    assert(served, 'Built client missed the feed at ' + base);
  } finally {
    await server.stop(true);
  }
}

type Mode = 'initial' | 'missing' | 'gitlab-failed' | 'gitlab-private' | 'broken' | 'recovery';

function workspace(mode: Mode) {
  const cwd = temp + '/' + mode;
  mkdirSync(cwd);
  for (const path of [
    'scripts',
    'tests',
    'src',
    'public',
    'index.html',
    'package.json',
    'tsconfig.json',
    'tsconfig.node.json',
    'tsconfig.app.json',
    'vite.config.ts',
  ]) {
    if (mode === 'broken' && path === 'index.html') continue;
    cpSync(path, cwd + '/' + path, {
      recursive: true,
      filter: (source) => resolve(source) !== resolve('public/data'),
    });
  }
  if (mode !== 'initial') {
    // Same TypeScript inputs across trials. Reuse only this run's compiler cache.
    for (const file of new Bun.Glob('*.tsbuildinfo').scanSync(temp + '/initial')) {
      cpSync(temp + '/initial/' + file, cwd + '/' + file);
    }
  }
  symlinkSync(resolve('node_modules'), cwd + '/node_modules', 'dir');
  writeFileSync(cwd + '/bunfig.toml', 'preload = ["./tests/packageFixture.ts"]\n');
  return cwd;
}

function build(mode: Mode, prior?: { contents: string; compatibleContents: string }) {
  const cwd = workspace(mode);
  const source = cwd + '/public' + feed;
  const compatibleSource = cwd + '/public' + compatibilityFeed;
  if (prior) {
    mkdirSync(cwd + '/public/data');
    writeFileSync(source, prior.contents);
    writeFileSync(compatibleSource, prior.compatibleContents);
  }
  const base = mode === 'recovery' ? '/heartbeat/' : '/';
  const time = new Date(start + (mode === 'initial' ? 0 : 30_000)).toISOString();
  const result = Bun.spawnSync(['bun', 'run', 'deploy-build'], {
    cwd,
    env: {
      ...env,
      GITHUB_TOKEN: 'offline-token-marker',
      HEARTBEAT_BASE: base,
      SNAPSHOT_TIME: time,
      MISSING: mode === 'missing' ? '1' : '',
      GITLAB_TRIAL:
        mode === 'gitlab-failed' ? 'failed' : mode === 'gitlab-private' ? 'private' : '',
      HTTPS_PROXY: 'http://127.0.0.1:1',
      HTTP_PROXY: 'http://127.0.0.1:1',
    },
  });
  const log = result.stdout.toString() + result.stderr.toString();
  assert(!log.includes('offline-token-marker'), 'Credential in build log');
  const requests = readFileSync(cwd + '/requests.log', 'utf8')
    .trim()
    .split('\n');
  const hashpool = 'gitlab.com/vnprc/hashpool';
  const repos = [
    'beacon21m/demo',
    'example/one',
    hashpool,
    'Routstr/demo',
    'soveng/two',
    'totemize/demo',
  ];
  const gitlabRequests = ['gitlab project'];
  if (mode !== 'gitlab-private') {
    gitlabRequests.push('gitlab commits', 'gitlab merge requests', 'gitlab issues');
    gitlabRequests.push(mode === 'gitlab-failed' ? 'gitlab releases failed' : 'gitlab releases');
  }
  assert.deepEqual(requests, [
    'catalog',
    'totemize',
    'beacon21m',
    'Routstr',
    'soveng',
    'beacon21m/demo',
    'example/one',
    ...gitlabRequests,
    'Routstr/demo',
    'soveng/two',
    'totemize/demo',
  ]);
  if (mode === 'initial' || mode === 'recovery') assert.equal(result.exitCode, 0, log);
  const contents = readFileSync(source, 'utf8');
  const compatibleContents = readFileSync(compatibleSource, 'utf8');
  const dist = cwd + '/dist';
  if (mode === 'missing' || mode === 'gitlab-failed' || mode === 'gitlab-private') {
    assert.notEqual(result.exitCode, 0);
    if (mode === 'missing') assert.match(log, /Incomplete refresh .*1 missing/);
    else {
      assert.match(log, /Incomplete refresh .*0 missing, 1 failed/);
      assert.match(
        log,
        mode === 'gitlab-failed'
          ? /GitLab releases: HTTP 502/
          : /Expected valid public GitLab project/,
      );
      assert(!log.includes('Untrusted diagnostic'));
    }
    assert(!existsSync(dist) && !log.includes('tsc -b'));
    assert.equal(contents, prior?.contents);
    assert.equal(compatibleContents, prior?.compatibleContents);
  } else {
    const data = CurrentDatasetSchema.parse(JSON.parse(contents));
    const compatibility = CurrentDatasetSchema.parse(JSON.parse(compatibleContents));
    assert.equal(data.coverage.successful, repos.length);
    assert.equal(data.coverage.ownersResolved, 4);
    assert.equal(data.generatedAt, time);
    assert.deepEqual(data.repos, repos);
    assert.deepEqual(data.groups['SEC-08'], ['example/one', hashpool]);
    assert.deepEqual(
      compatibility.repos,
      repos.filter((repo) => repo !== hashpool),
    );
    assert.deepEqual(compatibility.groups['SEC-08'], ['example/one']);
    assert.equal(compatibility.coverage.successful, repos.length - 1);
    assert.equal(compatibility.generatedAt, time);
    assert.deepEqual(
      data.events.map((event) => event.id),
      [
        'example/one:commit:one',
        'soveng/two:commit:two',
        hashpool + ':commit:' + 'a'.repeat(40),
        hashpool + ':pr_merged:7',
        hashpool + ':issue_closed:8',
        hashpool + ':release:release/1',
        hashpool + ':pr_opened:7',
        hashpool + ':issue_opened:8',
      ],
    );
    assert.deepEqual(
      data.events.filter((event) => event.repo === hashpool).map(({ url, actor }) => [url, actor]),
      [
        ['https://' + hashpool + '/-/commit/' + 'a'.repeat(40), 'Committer'],
        ['https://' + hashpool + '/-/merge_requests/7', 'merger'],
        ['https://' + hashpool + '/-/issues/8', 'reporter'],
        ['https://' + hashpool + '/-/releases/release%2F1', 'releaser'],
        ['https://' + hashpool + '/-/merge_requests/7', 'proposer'],
        ['https://' + hashpool + '/-/issues/8', 'reporter'],
      ],
    );
    assert.deepEqual(
      compatibility.events.map((event) => event.id),
      ['example/one:commit:one', 'soveng/two:commit:two'],
    );
    if (mode === 'broken') {
      assert.notEqual(result.exitCode, 0);
      assert.match(log, /resolve entry module.*index.html/i);
    } else {
      assert.equal(readFileSync(dist + feed, 'utf8'), contents);
      assert.equal(readFileSync(dist + compatibilityFeed, 'utf8'), compatibleContents);
      assert(
        readFileSync(dist + '/index.html', 'utf8').includes(`href="${base + feed.slice(1)}"`),
        'Missing script-free snapshot link',
      );
      for (const path of new Bun.Glob('**/*').scanSync({ cwd: dist, onlyFiles: true, dot: true })) {
        assert(
          !readFileSync(dist + '/' + path).includes('offline-token-marker'),
          'Credential in dist',
        );
        if (path.startsWith('data/')) assert([feed, compatibilityFeed].includes('/' + path));
      }
    }
  }
  console.log('ok - deploy-build', mode);
  return { contents, compatibleContents, dist, base, time };
}

try {
  const first = build('initial');
  await smoke(first);
  build('missing', first);
  build('gitlab-failed', first);
  build('gitlab-private', first);
  build('broken');
  assert.equal(readFileSync(first.dist + feed, 'utf8'), first.contents);
  assert.equal(readFileSync(first.dist + compatibilityFeed, 'utf8'), first.compatibleContents);
  const last = build('recovery');
  await smoke(last, first.time);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

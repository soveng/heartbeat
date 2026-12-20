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
const feed = '/data/events.json';

// Apply the project's _headers rules relative to the simulated Pages mount.
async function smoke({ dist, base, contents }: ReturnType<typeof build>, previous?: string) {
  let served = false;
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

    assert(entry, 'Smoke missed client module');
    served = false;
    const client = Bun.spawn(
      ['bun', 'tests/mountedClient.ts', entry, new URL(base, server.url).href],
      { env, stdout: 'pipe', stderr: 'inherit' },
    );
    assert.equal(await client.exited, 0, 'Built client did not load at ' + base);
    const url = new URL((await new Response(client.stdout).text()).trim());
    assert.equal(url.origin, server.url.origin, 'Unexpected client origin');
    const response = await fetch(url);
    assert.equal(response.status, 200, 'Client GET ' + url.pathname + ' at ' + base);
    assert.equal(await response.text(), contents);
    assert(served, 'Built client missed the feed at ' + base);
  } finally {
    await server.stop(true);
  }
}

type Mode = 'initial' | 'missing' | 'broken' | 'recovery';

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

function build(mode: Mode, prior?: string) {
  const cwd = workspace(mode);
  const source = cwd + '/public' + feed;
  if (prior) {
    mkdirSync(cwd + '/public/data');
    writeFileSync(source, prior);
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
      HTTPS_PROXY: 'http://127.0.0.1:1',
      HTTP_PROXY: 'http://127.0.0.1:1',
    },
  });
  const log = result.stdout.toString() + result.stderr.toString();
  assert(!log.includes('offline-token-marker'), 'Credential in build log');
  const requests = readFileSync(cwd + '/requests.log', 'utf8')
    .trim()
    .split('\n');
  const repos = ['beacon21m/demo', 'example/one', 'Routstr/demo', 'soveng/two', 'totemize/demo'];
  assert.deepEqual(requests, ['catalog', 'totemize', 'beacon21m', 'Routstr', 'soveng', ...repos]);
  if (mode === 'initial' || mode === 'recovery') assert.equal(result.exitCode, 0, log);
  const contents = readFileSync(source, 'utf8');
  const dist = cwd + '/dist';
  if (mode === 'missing') {
    assert.notEqual(result.exitCode, 0);
    assert.match(log, /Incomplete refresh .*1 missing/);
    assert(!existsSync(dist) && !log.includes('tsc -b'));
    assert.equal(contents, prior);
  } else {
    const data = CurrentDatasetSchema.parse(JSON.parse(contents));
    assert.equal(data.coverage.successful, repos.length);
    assert.equal(data.coverage.ownersResolved, 4);
    assert.equal(data.generatedAt, time);
    assert.deepEqual(data.repos, repos);
    assert.deepEqual(
      data.events.map((event) => event.id),
      ['example/one:commit:one', 'soveng/two:commit:two'],
    );
    if (mode === 'broken') {
      assert.notEqual(result.exitCode, 0);
      assert.match(log, /resolve entry module.*index.html/i);
    } else {
      assert.equal(readFileSync(dist + feed, 'utf8'), contents);
      for (const path of new Bun.Glob('**/*').scanSync({ cwd: dist, onlyFiles: true, dot: true })) {
        assert(
          !readFileSync(dist + '/' + path).includes('offline-token-marker'),
          'Credential in dist',
        );
        if (path.startsWith('data/')) assert.equal('/' + path, feed);
      }
    }
  }
  console.log('ok - deploy-build', mode);
  return { contents, dist, base, time };
}

try {
  const first = build('initial');
  await smoke(first);
  build('missing', first.contents);
  build('broken');
  assert.equal(readFileSync(first.dist + feed, 'utf8'), first.contents);
  const last = build('recovery');
  await smoke(last, first.time);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { CurrentDatasetSchema } from '../src/types';
import { checkCompatibilityFeed, checkFeed, checkSite } from './hostedSmoke';

afterEach(() => mock.restore());

const network: { fetch(...args: Parameters<typeof fetch>): Promise<Response> } = globalThis;
const base = new URL('https://example.test/dashboard/');
const now = () => Date.parse('2026-01-02T00:00:00.000Z');
const at = (offset: number) => new Date(now() + offset).toISOString();
const noWait = async () => {};
const quiet = {
  generatedAt: at(-12 * 3600_000),
  repos: ['one/two'],
  windowDays: 90,
  events: [],
  groups: { 'SEC-08': ['one/two'] },
  catalog: {
    projectCount: 1,
    skippedLinkCount: 0,
    source: 'local',
    groupCounts: { 'SEC-08': 1 },
    emptyGroups: [],
  },
  coverage: {
    requested: 1,
    successful: 1,
    missing: 0,
    failed: 0,
    unattempted: 0,
    ownersRequested: 1,
    ownersResolved: 1,
    sampled: true,
    capped: { commits: 0, pullRequests: 0, issues: 0, releases: 0 },
    omittedFuture: 0,
  },
};

const cache = { 'cache-control': 'public, max-age=0, must-revalidate' };
const feed = (overrides = {}) => Response.json({ ...quiet, ...overrides }, { headers: cache });
const verify = (after?: string) => checkFeed(base, after, { strict: true, pause: noWait, now });

describe('publication smoke', () => {
  test('accepts quiet coverage through twelve hours only', async () => {
    const request = spyOn(network, 'fetch').mockResolvedValueOnce(feed());
    expect((await verify()).events).toEqual([]);
    for (const patch of [
      { generatedAt: at(-12 * 3600_000 - 1) },
      { generatedAt: at(1) },
      { generatedAt: 'bad' },
      { events: {} },
      { coverage: undefined },
      { coverage: { ...quiet.coverage, missing: 1 } },
    ]) {
      request.mockResolvedValueOnce(feed(patch));
      await expect(verify()).rejects.toThrow();
    }
  });

  test('waits for a newer generation with bounded GETs only', async () => {
    const request = spyOn(network, 'fetch').mockImplementation(async () => feed());
    await expect(verify(quiet.generatedAt)).rejects.toThrow('unchanged');
    expect(request).toHaveBeenCalledTimes(21);
    request.mockResolvedValueOnce(feed()).mockResolvedValueOnce(feed({ generatedAt: at(0) }));
    expect((await verify(quiet.generatedAt)).generatedAt).toBe(at(0));
    for (const [input, options] of request.mock.calls) {
      expect(String(input)).toBe('https://example.test/dashboard/data/events-v2.json');
      expect(options?.redirect).toBe('manual');
      expect(options?.method ?? 'GET').toBe('GET');
    }
  });

  test('waits through the known legacy generation until current coverage arrives', async () => {
    const previous = '2026-07-31T19:53:35.121Z';
    const clock = () => Date.parse('2026-12-20T00:00:00Z');
    const generatedAt = new Date(clock()).toISOString();
    const request = spyOn(network, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(feed({ generatedAt: previous, coverage: undefined }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(feed({ generatedAt: previous }))
      .mockResolvedValueOnce(feed({ generatedAt }));
    expect((await checkFeed(base, previous, { pause: noWait, now: clock })).generatedAt).toBe(
      generatedAt,
    );
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      base + 'data/events-v2.json',
      base + 'data/events.json',
      base + 'data/events-v2.json',
      base + 'data/events.json',
      base + 'data/events-v2.json',
    ]);
  });

  test('rejects newer legacy data and malformed unchanged data without waiting', async () => {
    const request = spyOn(network, 'fetch')
      .mockResolvedValueOnce(feed({ generatedAt: at(0), coverage: undefined }))
      .mockResolvedValueOnce(feed({ coverage: undefined, events: null }))
      .mockResolvedValueOnce(feed({ coverage: { ...quiet.coverage, capped: undefined } }));
    for (let i = 0; i < 3; i++) {
      await expect(verify(quiet.generatedAt)).rejects.toThrow('invalid dataset');
    }
    expect(request).toHaveBeenCalledTimes(3);
  });

  test('rejects regression, missing output and uncertainty without retry', async () => {
    const request = spyOn(network, 'fetch')
      .mockResolvedValueOnce(Response.redirect('https://other.test/data/events.json', 302))
      .mockResolvedValueOnce(feed())
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValue(new Error('timeout'));
    await expect(verify(at(-1))).rejects.toThrow('302');
    await expect(verify(at(-1))).rejects.toThrow('regressed');
    await expect(verify()).rejects.toThrow('404');
    await expect(verify(at(-1))).rejects.toThrow('uncertain');
    expect(request).toHaveBeenCalledTimes(4);
  });

  test('rejects first-rollout fallback for the wrong v1 generation or a non-404 v2 error', async () => {
    const request = spyOn(network, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(feed({ generatedAt: at(0) }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(verify(quiet.generatedAt)).rejects.toThrow('404');
    await expect(verify(quiet.generatedAt)).rejects.toThrow('500');
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      base + 'data/events-v2.json',
      base + 'data/events.json',
      base + 'data/events-v2.json',
    ]);
  });

  test('waits through Pages HTML for missing v2 only when the mounted root and prior v1 match', async () => {
    const oldPage = '<!doctype html><title>Previous deployment</title>';
    const html = (body = oldPage) =>
      new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    const request = spyOn(network, 'fetch')
      .mockResolvedValueOnce(html())
      .mockResolvedValueOnce(html())
      .mockResolvedValueOnce(feed())
      .mockResolvedValueOnce(feed({ generatedAt: at(0) }));
    expect((await verify(quiet.generatedAt)).generatedAt).toBe(at(0));
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      base + 'data/events-v2.json',
      base.href,
      base + 'data/events.json',
      base + 'data/events-v2.json',
    ]);

    request.mockClear();
    request
      .mockResolvedValueOnce(html())
      .mockResolvedValueOnce(html('Different page'))
      .mockResolvedValueOnce(html())
      .mockResolvedValueOnce(html())
      .mockResolvedValueOnce(feed({ generatedAt: at(0) }))
      .mockResolvedValueOnce(
        new Response('{', { headers: { ...cache, 'content-type': 'application/json' } }),
      )
      .mockResolvedValueOnce(html());
    await expect(verify(quiet.generatedAt)).rejects.toThrow('differs from the mounted root');
    await expect(verify(quiet.generatedAt)).rejects.toThrow(
      'v1 did not verify the prior generation',
    );
    await expect(verify(quiet.generatedAt)).rejects.toThrow('publication uncertain');
    await expect(verify()).rejects.toThrow('HTTP 200, text/html');
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      base + 'data/events-v2.json',
      base.href,
      base + 'data/events-v2.json',
      base.href,
      base + 'data/events.json',
      base + 'data/events-v2.json',
      base + 'data/events-v2.json',
    ]);
  });
});

test('requires the compatibility feed to have the same GitHub rows and generation', async () => {
  const hashpool = 'gitlab.com/vnprc/hashpool';
  const current = CurrentDatasetSchema.parse({
    ...quiet,
    repos: [...quiet.repos, hashpool],
    groups: { 'SEC-08': [...quiet.repos, hashpool] },
    catalog: { ...quiet.catalog, groupCounts: { 'SEC-08': 2 } },
    coverage: { ...quiet.coverage, requested: 2, successful: 2 },
  });
  const commit = {
    repo: 'one/two',
    type: 'commit',
    id: 'one/two:commit:one',
    timestamp: quiet.generatedAt,
    url: 'https://github.com/one/two/commit/one',
    title: 'Commit',
    actor: 'Dev',
    shortId: 'one',
  };
  const request = spyOn(network, 'fetch')
    .mockResolvedValueOnce(feed())
    .mockResolvedValueOnce(feed({ events: [commit] }))
    .mockResolvedValueOnce(feed({ generatedAt: at(0) }));
  await expect(checkCompatibilityFeed(base, true, current)).resolves.toBeUndefined();
  for (let i = 0; i < 2; i++) {
    await expect(checkCompatibilityFeed(base, true, current)).rejects.toThrow(
      'GitHub compatibility feed does not match current generation',
    );
  }
  for (const [url] of request.mock.calls) {
    expect(String(url)).toBe('https://example.test/dashboard/data/events.json');
  }
});

describe('site smoke', () => {
  test('checks each GET under the deployed base and rejects HTML in either asset', async () => {
    const image = 'https://heartbeat.sovereignengineering.io/soveng-og-logo.jpg';
    const valid =
      `<meta property="og:image" content="${image}">
      <meta property="og:image:secure_url" content="${image}">
      <meta name="twitter:image" content="${image}">` +
      '<title>heartbeat Sovereign Engineering</title><script src="./assets/index.js"></script><link rel="stylesheet" href="/dashboard/assets/index.css">';
    let html = valid;
    const headers = new Headers({
      ...cache,
      'content-type': 'text/html',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'",
      'x-frame-options': 'DENY',
      'permissions-policy': 'camera=()',
      'referrer-policy': 'strict-origin-when-cross-origin',
    });
    let wrongAsset = '';
    let redirect: string | null = null;
    const request = spyOn(network, 'fetch').mockImplementation(async (url, options) => {
      if (redirect !== null && String(url) === base + redirect) {
        expect(options?.redirect).toBe('manual');
        return Response.redirect('https://other.test/', 302);
      }
      if (String(url) === base.href) return new Response(html, { headers });
      if (String(url) === base + 'soveng-og-logo.jpg') {
        return new Response(Uint8Array.of(255, 216, 255), {
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      const ext = String(url).endsWith('js') ? 'js' : 'css';
      expect(String(url)).toBe(base + 'assets/index.' + ext);
      return new Response(wrongAsset === ext ? html : '/* ok */', {
        headers: {
          'content-type': ext === 'js' ? 'text/javascript' : 'text/css',
          'cache-control': 'public, max-age=31536000, immutable',
        },
      });
    });
    await checkSite(base, true);
    expect(request).toHaveBeenCalledTimes(4);
    for (wrongAsset of ['js', 'css'])
      await expect(checkSite(base, true)).rejects.toThrow('HTML at');
    wrongAsset = '';
    for (redirect of ['', 'assets/index.js', 'assets/index.css', 'soveng-og-logo.jpg']) {
      await expect(checkSite(base, true)).rejects.toThrow('302');
    }
    redirect = null;
    for (const path of ['/index.js', '../index.js', 'https://other.test/dashboard/index.js']) {
      html = valid.replace('./assets/index.js', path);
      await expect(checkSite(base, true)).rejects.toThrow('outside deployed base');
    }
    for (html of [
      valid.replace(image, image + '.bad'),
      valid.replace('twitter:image', 'missing'),
      valid.replace('og:image:secure_url', 'og:image'),
    ]) {
      await expect(checkSite(base, true)).rejects.toThrow('social image');
    }
    html = valid;
    headers.delete('x-frame-options');
    await expect(checkSite(base, true)).rejects.toThrow('x-frame-options');
    await checkSite(base, false);
  });
});

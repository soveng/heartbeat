import { isDeepStrictEqual } from 'node:util';
import { CurrentDatasetSchema, DatasetSchema, GITLAB_REPO_PREFIX, snapshotAge } from '../src/types';

const strictHeaders = {
  'content-security-policy': "default-src 'self'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=()',
};

function requireHeader(headers: Headers, name: string, expected: string) {
  const directives = headers
    .get(name)
    ?.split(/[,;]/)
    .map((value) => value.trim());
  if (!directives?.includes(expected)) throw new Error(`expected ${name} to include ${expected}`);
}

function revalidate(headers: Headers) {
  requireHeader(headers, 'cache-control', 'max-age=0');
  requireHeader(headers, 'cache-control', 'must-revalidate');
}

class UnexpectedResponse extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// One GET per resource. Limit decoded bytes even when content-length is absent or compressed.
async function read(url: URL, strict: boolean, ...types: string[]) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
    redirect: strict ? 'manual' : 'follow',
  });
  const { body, headers, status } = response;
  const type = headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (status !== 200 || !body || !type || !types.includes(type)) {
    await body?.cancel();
    throw new UnexpectedResponse(
      status,
      `${url.pathname} returned HTTP ${status}, ${type ?? 'no content type'}`,
    );
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32 * 1024 * 1024) throw new Error(`${url.pathname} exceeds 32 MiB`);
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  if (!size) throw new Error(`${url.pathname} is empty`);
  return { headers, bytes: Buffer.concat(chunks), type, url: new URL(response.url || url) };
}

async function readFeedJson(url: URL, strict: boolean) {
  const { headers, bytes } = await read(url, strict, 'application/json');
  revalidate(headers);
  return JSON.parse(bytes.toString()) as unknown;
}

async function readFeed(base: URL, strict: boolean, previous?: number) {
  const url = new URL('data/events-v2.json', base);
  const types = previous === undefined ? ['application/json'] : ['application/json', 'text/html'];
  const response = await read(url, strict, ...types).catch((error: unknown) => {
    if (previous === undefined || !(error instanceof UnexpectedResponse) || error.status !== 404)
      throw error;
    return error;
  });
  if (response instanceof UnexpectedResponse || response.type === 'text/html') {
    if (!(response instanceof UnexpectedResponse)) {
      const root = await read(base, strict, 'text/html');
      if (!response.bytes.equals(root.bytes)) {
        throw new Error(`${url.pathname} returned HTML that differs from the mounted root`);
      }
    }
    // Pages can return the root HTML for a missing asset. Confirm the old v1 generation before waiting.
    const legacy = DatasetSchema.safeParse(
      await readFeedJson(new URL('data/events.json', base), strict),
    );
    if (
      legacy.success &&
      Date.parse(legacy.data.generatedAt) === previous &&
      legacy.data.repos.every((repo) => !repo.startsWith(GITLAB_REPO_PREFIX))
    ) {
      return null;
    }
    if (response instanceof UnexpectedResponse) throw response;
    throw new Error(`${url.pathname} returned HTML and v1 did not verify the prior generation`);
  }
  revalidate(response.headers);
  const json: unknown = JSON.parse(response.bytes.toString());
  const parsed = CurrentDatasetSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  throw new Error('invalid dataset or incomplete coverage');
}

export async function checkCompatibilityFeed(
  base: URL,
  strict: boolean,
  current: ReturnType<typeof CurrentDatasetSchema.parse>,
) {
  const json = await readFeedJson(new URL('data/events.json', base), strict);
  const legacy = CurrentDatasetSchema.safeParse(json);
  const isGitHub = (repo: string) => !repo.startsWith(GITLAB_REPO_PREFIX);
  if (
    !legacy.success ||
    Date.parse(legacy.data.generatedAt) !== Date.parse(current.generatedAt) ||
    legacy.data.windowDays !== current.windowDays ||
    !isDeepStrictEqual(legacy.data.repos, current.repos.filter(isGitHub)) ||
    !isDeepStrictEqual(
      legacy.data.events,
      current.events.filter((event) => isGitHub(event.repo)),
    )
  ) {
    throw new Error('GitHub compatibility feed does not match current generation');
  }
}

export async function checkFeed(
  base: URL,
  after?: string,
  {
    strict = false,
    pause = () => Bun.sleep(30_000),
    now = Date.now,
  }: {
    strict?: boolean;
    pause?: () => Promise<void>;
    now?: () => number;
  } = {},
) {
  if (after !== undefined && ['invalid', 'future'].includes(snapshotAge(after, now()))) {
    throw new Error('expected a valid previous generation');
  }
  const previous = after === undefined ? undefined : Date.parse(after);

  for (let attempt = 0; ; attempt++) {
    const data = await readFeed(base, strict, previous).catch((error) => {
      throw new Error(`feed verification failed, publication uncertain. ${error.message}`);
    });
    if (data) {
      const age = snapshotAge(data.generatedAt, now());
      if (age === 'invalid' || age === 'future') throw new Error(`${age} generation`);
      const generated = Date.parse(data.generatedAt);
      if (previous === undefined || generated > previous) {
        if (age === 'stale') throw new Error('stale generation');
        return data;
      }
      if (generated < previous) throw new Error('generation regressed');
    }
    if (attempt === 20) throw new Error('generation unchanged after 21 checks');
    await pause();
  }
}

export async function checkSite(base: URL, strict: boolean) {
  const root = await read(base, strict, 'text/html');
  requireHeader(root.headers, 'x-content-type-options', 'nosniff');
  if (strict) {
    revalidate(root.headers);
    for (const directive of ["script-src 'self'", "connect-src 'self'", "base-uri 'none'"]) {
      requireHeader(root.headers, 'content-security-policy', directive);
    }
    for (const [header, value] of Object.entries(strictHeaders)) {
      requireHeader(root.headers, header, value);
    }
  }
  const html = root.bytes.toString();
  if (!html.includes('heartbeat') || !html.includes('Sovereign Engineering')) {
    throw new Error('missing heartbeat branding');
  }

  const js = new Set<string>();
  const css = new Set<string>();
  // Preview mounts keep production metadata. Probe the same image in this build.
  const card = new URL('https://heartbeat.sovereignengineering.io/soveng-og-logo.jpg');
  const tags = ['property="og:image"', 'property="og:image:secure_url"', 'name="twitter:image"'];
  const rewriter = new HTMLRewriter();
  const images = tags.map((tag) => {
    const values: (string | null)[] = [];
    rewriter.on(`meta[${tag}]`, {
      element(element) {
        values.push(element.getAttribute('content'));
      },
    });
    return values;
  });
  rewriter
    .on('script[src]', {
      element(element) {
        const src = element.getAttribute('src');
        if (src) js.add(src);
      },
    })
    .on('link[rel="stylesheet"][href]', {
      element(element) {
        const href = element.getAttribute('href');
        if (href) css.add(href);
      },
    })
    .transform(html);
  if (strict && images.some((values) => values.length !== 1 || values[0] !== card.href)) {
    throw new Error('missing or invalid social image metadata');
  }
  if (!js.size || !css.size) throw new Error('missing JS or CSS reference');
  if ([...js].some((path) => css.has(path))) throw new Error('JS and CSS share a path');

  for (const path of [...js, ...css]) {
    const url = new URL(path, root.url);
    if (url.origin !== root.url.origin || !url.pathname.startsWith(root.url.pathname)) {
      throw new Error('asset outside deployed base');
    }
    const types = js.has(path) ? ['application/javascript', 'text/javascript'] : ['text/css'];
    const asset = await read(url, strict, ...types);
    if (/^\s*</.test(asset.bytes.toString())) throw new Error(`HTML at ${url.pathname}`);
    if (strict) {
      requireHeader(asset.headers, 'cache-control', 'max-age=31536000');
      requireHeader(asset.headers, 'cache-control', 'immutable');
    }
  }

  const image = await read(new URL(card.pathname.slice(1), root.url), strict, 'image/jpeg');
  if (!image.bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    throw new Error('invalid OpenGraph JPEG');
  }
}

async function main() {
  const args = process.argv.slice(2);
  const raw = args.find((arg) => !arg.startsWith('--')) ?? process.env.HOSTED_BASE_URL;
  if (!raw) throw new Error('Pass a base URL or set HOSTED_BASE_URL.');
  const base = new URL(raw);
  if (!['http:', 'https:'].includes(base.protocol)) throw new Error('Expected HTTP or HTTPS.');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  if (args.includes('--after')) throw new Error('Use --after=<ISO timestamp>.');
  const after = args.find((arg) => arg.startsWith('--after='))?.slice('--after='.length);
  const strict =
    args.includes('--strict-headers') || process.env.HOSTED_SMOKE_STRICT_HEADERS === '1';
  const data = await checkFeed(base, after, { strict });
  await checkCompatibilityFeed(base, strict, data);
  console.log(
    `ok - ${after ? 'advanced' : 'fresh'} generation ${data.generatedAt}, ${data.events.length} events`,
  );
  await checkSite(base, strict);
  console.log('ok - root, JS, CSS, OpenGraph image and headers');
}

if (import.meta.main) {
  main().catch((error) => {
    console.error('not ok -', error.message);
    process.exitCode = 1;
  });
}

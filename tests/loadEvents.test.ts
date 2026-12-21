import { expect, test } from 'bun:test';
import { loadEvents } from '../src/lib/loadEvents';

const legacy = {
  generatedAt: '2026-05-09T00:00:00Z',
  windowDays: 90,
  repos: ['soveng/heartbeat'],
  events: [],
};

test('loads a quiet legacy snapshot and keeps coverage unknown', async () => {
  const { signal } = new AbortController();
  const result = await loadEvents(signal, async (url, init) => {
    expect(url).toBe('/data/events-v2.json');
    expect(init.cache).toBe('no-cache');
    expect(init.signal?.aborted).toBe(false);
    return Response.json(legacy);
  });

  expect(result).toEqual({ status: 'quiet', data: { ...legacy, groups: {} } });
});

test('distinguishes network and HTTP failures from malformed data, then retries', async () => {
  const { signal } = new AbortController();
  const network = await loadEvents(signal, async () => {
    throw new Error('network unavailable');
  });
  const attempts: string[] = [];
  const http = await loadEvents(signal, async (url) => {
    attempts.push(url);
    return new Response(null, { status: 404 });
  });
  const damagedBody = new ReadableStream({
    start(controller) {
      controller.error(new Error('connection reset'));
    },
  });
  const truncated = await loadEvents(signal, async () => new Response(damagedBody));
  const invalidJson = await loadEvents(signal, async () => new Response('{'));
  const invalidShape = await loadEvents(signal, async () => Response.json({ events: [] }));
  const recovered = await loadEvents(signal, async () => Response.json(legacy));

  expect(network).toEqual({ status: 'request-failure' });
  expect(http).toEqual({ status: 'request-failure' });
  expect(attempts).toEqual(['/data/events-v2.json']);
  expect(truncated).toEqual({ status: 'request-failure' });
  expect(invalidJson.status).toBe('malformed');
  expect(invalidShape.status).toBe('malformed');
  expect(recovered.status).toBe('quiet');
});

test('ignores late replies from cancelled requests', async () => {
  const cancelled = new AbortController();
  const response = Promise.withResolvers<Response>();
  let requestSignal: RequestInit['signal'];
  const pending = loadEvents(cancelled.signal, (_, init) => {
    requestSignal = init.signal;
    return response.promise;
  });

  expect(requestSignal?.aborted).toBe(false);
  cancelled.abort();
  expect(requestSignal?.aborted).toBe(true);
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const current = await loadEvents(new AbortController().signal, async () => Response.json(legacy));
  response.resolve(Response.json(legacy));

  expect(current.status).toBe('quiet');
});

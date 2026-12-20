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
    expect(url).toBe('/data/events.json');
    expect(init).toEqual({ cache: 'no-cache', signal });
    return Response.json(legacy);
  });

  expect(result).toMatchObject({ status: 'quiet', coverage: 'unknown', data: legacy });
});

test('distinguishes network and HTTP failures from malformed data, then retries', async () => {
  const { signal } = new AbortController();
  const network = await loadEvents(signal, async () => {
    throw new Error('network unavailable');
  });
  const http = await loadEvents(signal, async () => new Response(null, { status: 404 }));
  const invalidJson = await loadEvents(signal, async () => new Response('{'));
  const invalidShape = await loadEvents(signal, async () => Response.json({ events: [] }));
  const recovered = await loadEvents(signal, async () => Response.json(legacy));

  expect(network).toMatchObject({ status: 'request-failure', message: 'network unavailable' });
  expect(http).toMatchObject({
    status: 'request-failure',
    message: expect.stringContaining('404'),
  });
  expect(invalidJson.status).toBe('malformed');
  expect(invalidShape.status).toBe('malformed');
  expect(recovered.status).toBe('quiet');
});

test('ignores late replies from cancelled requests', async () => {
  const cancelled = new AbortController();
  const response = Promise.withResolvers<Response>();
  const pending = loadEvents(cancelled.signal, () => response.promise);

  cancelled.abort();
  const current = await loadEvents(new AbortController().signal, async () => Response.json(legacy));
  response.resolve(Response.json(legacy));

  expect(current.status).toBe('quiet');
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});

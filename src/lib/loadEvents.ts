import { DatasetSchema, type Dataset } from '../types';

const REQUEST_TIMEOUT_MS = 30_000;

export type SnapshotResult =
  | { status: 'ready' | 'quiet'; data: Dataset }
  | { status: 'request-failure' | 'timeout' | 'malformed' };

export async function loadEvents(
  signal: AbortSignal,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<SnapshotResult> {
  signal.throwIfAborted();
  const url = `${import.meta.env.BASE_URL ?? '/'}data/events-v2.json`;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const interrupted = new Promise<undefined>((resolve) => {
    controller.signal.addEventListener('abort', () => resolve(undefined), { once: true });
  });
  const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);

  const read = async () => {
    const response = await request(url, { cache: 'no-cache', signal: controller.signal });
    controller.signal.throwIfAborted();
    if (response.ok) return response.text();
    void response.body?.cancel().catch(() => {});
  };
  const body = await Promise.race([read().catch(() => undefined), interrupted]).finally(() => {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  });
  signal.throwIfAborted();
  if (controller.signal.aborted) return { status: 'timeout' };
  if (body === undefined) return { status: 'request-failure' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { status: 'malformed' };
  }
  const result = DatasetSchema.safeParse(parsed);
  if (!result.success) return { status: 'malformed' };
  return { status: result.data.events.length ? 'ready' : 'quiet', data: result.data };
}

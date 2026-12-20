import { DatasetSchema, type Dataset } from '../types';

export type SnapshotResult =
  | { status: 'ready' | 'quiet'; data: Dataset; coverage: 'known' | 'unknown' }
  | { status: 'request-failure' | 'malformed'; message: string };

export async function loadEvents(
  signal: AbortSignal,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<SnapshotResult> {
  const url = `${import.meta.env.BASE_URL ?? '/'}data/events.json`;
  let response: Response;
  try {
    response = await request(url, { cache: 'no-cache', signal });
  } catch (error) {
    signal.throwIfAborted();
    return {
      status: 'request-failure',
      message: error instanceof Error ? error.message : String(error),
    };
  }

  signal.throwIfAborted();
  if (!response.ok) {
    return {
      status: 'request-failure',
      message: `Failed to load events.json: ${response.status} ${response.statusText}`,
    };
  }

  try {
    const data = DatasetSchema.parse(await response.json());
    signal.throwIfAborted();
    return {
      status: data.events.length === 0 ? 'quiet' : 'ready',
      data,
      coverage: 'coverage' in data ? 'known' : 'unknown',
    };
  } catch (error) {
    signal.throwIfAborted();
    return {
      status: 'malformed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

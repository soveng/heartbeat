import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { snapshotAge, STALE_AFTER_MS } from '../types';
import { loadEvents, type SnapshotResult } from './loadEvents';

type SnapshotState = { status: 'loading' } | SnapshotResult;

export function useEventSnapshot() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SnapshotState>({ status: 'loading' });
  const activeRequest = useRef<AbortController | null>(null);

  const retry = useCallback(() => {
    activeRequest.current?.abort();
    setState({ status: 'loading' });
    setAttempt((previous) => previous + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    activeRequest.current = controller;
    loadEvents(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setState(result);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: 'request-failure',
          message: error instanceof Error ? error.message : String(error),
        });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const generatedAt = 'data' in state ? state.data.generatedAt : undefined;
  const freshness = useSnapshotAge(generatedAt);
  return { state, freshness, retry } as const;
}

function useSnapshotAge(generatedAt: string | undefined) {
  const getAge = (): ReturnType<typeof snapshotAge> | null =>
    generatedAt === undefined ? null : snapshotAge(generatedAt, Date.now());
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (generatedAt === undefined) return () => {};
      const generatedMs = Date.parse(generatedAt);
      let timeout: ReturnType<typeof setTimeout>;
      const refresh = () => {
        clearTimeout(timeout);
        const now = Date.now();
        const age = snapshotAge(generatedAt, now);
        if (age === 'fresh' || age === 'future') {
          const next = age === 'fresh' ? generatedMs + STALE_AFTER_MS + 1 : generatedMs;
          timeout = setTimeout(refresh, Math.min(next - now, 2_147_483_647));
        }
        onChange();
      };

      refresh();
      document.addEventListener('visibilitychange', refresh);
      return () => {
        clearTimeout(timeout);
        document.removeEventListener('visibilitychange', refresh);
      };
    },
    [generatedAt],
  );

  return useSyncExternalStore<ReturnType<typeof snapshotAge> | null>(subscribe, getAge);
}

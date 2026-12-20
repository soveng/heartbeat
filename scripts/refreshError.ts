// Only expose messages built from known labels, counts and status codes.
export class RefreshError extends Error {}

export function failureReason(error: unknown): string {
  return error instanceof RefreshError ? error.message : 'Refresh failed';
}

export class StopRefresh extends RefreshError {}

export function requestSignal(run?: AbortSignal) {
  const timeout = AbortSignal.timeout(30_000);
  return run ? AbortSignal.any([run, timeout]) : timeout;
}

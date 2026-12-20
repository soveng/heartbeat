// Only expose messages built from known labels, counts and status codes.
export class RefreshError extends Error {}

export function failureReason(error: unknown): string {
  return error instanceof RefreshError ? error.message : 'Refresh failed';
}

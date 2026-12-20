import { REQUEST_LIMITS, type Dataset, type snapshotAge } from '../types';

export function SnapshotInfo({
  data,
  freshness,
}: {
  data: Dataset;
  freshness: ReturnType<typeof snapshotAge> | null;
}) {
  const generatedLabel =
    new Date(data.generatedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const coverage = data.coverage;
  const capped = coverage?.capped;
  const limits: [string, number][] = capped
    ? [
        ['commits', capped.commits],
        ['pull requests', capped.pullRequests],
        ['issues', capped.issues],
        ['releases', capped.releases],
      ]
    : [];
  const caps = limits.filter(([, count]) => count > 0);
  const repoLabel = data.repos.length === 1 ? 'repository' : 'repositories';

  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-xs text-muted">
      <p>
        {freshness === 'stale' && <strong className="text-amber-300">Stale · </strong>}
        {freshness === 'future' && (
          <strong className="text-amber-300">Ahead of device time · </strong>
        )}
        {freshness === 'fresh' && 'Fetched '}
        <time dateTime={data.generatedAt}>{generatedLabel}</time>
      </p>
      <details className="max-w-full">
        <summary className="cursor-pointer underline decoration-dotted underline-offset-2">
          {coverage ? 'Sampled coverage' : 'Coverage unknown'}
        </summary>
        <div className="space-y-1 pt-1">
          <p>
            {data.windowDays}-day window across {data.repos.length.toLocaleString()} {repoLabel}.
          </p>
          {coverage ? (
            <p>
              Each repo request checks up to {REQUEST_LIMITS.commits} commits, {REQUEST_LIMITS.prs}{' '}
              pull requests, {REQUEST_LIMITS.issues} issues and {REQUEST_LIMITS.releases} releases.
              {data.aliases &&
                Object.keys(data.aliases).length > 0 &&
                ' The feed combines activity from requests for the same repo.'}
            </p>
          ) : (
            <p>This older snapshot has no coverage metadata.</p>
          )}
          {caps.length > 0 && (
            <p>
              More pages available for{' '}
              {caps
                .map(([kind, count]) => `${kind} (${count} ${count === 1 ? 'repo' : 'repos'})`)
                .join(', ')}
              .
            </p>
          )}
          <p>Closed pull requests and issues name the author.</p>
        </div>
      </details>
    </div>
  );
}

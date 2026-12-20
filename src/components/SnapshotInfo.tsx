import type { Dataset, snapshotAge } from '../types';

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
  const caps = capped
    ? [
        ['commits', capped.commits],
        ['pull requests', capped.pullRequests],
        ['issues', capped.issues],
        ['releases', capped.releases],
      ].filter(([, count]) => Number(count) > 0)
    : [];

  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-xs text-zinc-400">
      <p>
        {freshness === 'stale' && <strong className="text-amber-300">Stale snapshot. </strong>}
        {freshness === 'future' && (
          <strong className="text-amber-300">Snapshot time is ahead of this device. </strong>
        )}
        Fetched <time dateTime={data.generatedAt}>{generatedLabel}</time>
      </p>
      <details className="max-w-full">
        <summary className="cursor-pointer underline decoration-dotted underline-offset-2">
          {coverage ? 'Sampled coverage' : 'Coverage unknown'}
        </summary>
        <div className="space-y-1 pt-1">
          <p>
            {data.windowDays}-day window across {data.repos.length.toLocaleString()} repositories.
          </p>
          <p>
            {coverage
              ? 'Per repo, the feed checks up to 100 commits, 50 pull requests, 50 issues and 20 releases.'
              : 'This older snapshot has no coverage metadata.'}
          </p>
          {caps.length > 0 && (
            <p>
              More pages available for{' '}
              {caps.map(([kind, count]) => `${kind} (${count} repos)`).join(', ')}.
            </p>
          )}
          <p>Closed pull requests and issues name the author.</p>
        </div>
      </details>
    </div>
  );
}

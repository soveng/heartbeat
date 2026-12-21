import { REQUEST_LIMITS, type Dataset, type snapshotAge } from '../types';
import type { RequestLabel } from '../eventTypes';

export function SnapshotInfo({
  data,
  freshness,
  requestLabel,
}: {
  data: Dataset;
  freshness: ReturnType<typeof snapshotAge> | null;
  requestLabel: RequestLabel;
}) {
  const generatedLabel =
    new Date(data.generatedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const coverage = data.coverage;
  const capped = coverage?.capped;
  const requests = {
    PR: 'pull requests',
    MR: 'merge requests',
    'PR/MR': 'pull or merge requests',
  }[requestLabel];
  const sources = { PR: 'GitHub', MR: 'GitLab', 'PR/MR': 'GitHub and GitLab' }[requestLabel];
  const limits: [string, number][] = capped
    ? [
        ['commits', capped.commits],
        [requests, capped.pullRequests],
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
            {data.windowDays}-day window across {data.repos.length.toLocaleString()} {repoLabel} on{' '}
            {sources}.
          </p>
          {coverage ? (
            <p>
              Each repo request checks up to {REQUEST_LIMITS.commits} commits, {REQUEST_LIMITS.prs}{' '}
              {requests}, {REQUEST_LIMITS.issues} issues and {REQUEST_LIMITS.releases} releases.
              {data.aliases &&
                Object.keys(data.aliases).length > 0 &&
                ' The feed combines activity from requests for the same repo.'}
            </p>
          ) : (
            <p>This older snapshot has no coverage metadata.</p>
          )}
          {caps.length > 0 && (
            <p>
              More pages may be available for{' '}
              {caps
                .map(([kind, count]) => `${kind} (${count} ${count === 1 ? 'repo' : 'repos'})`)
                .join(', ')}
              .
            </p>
          )}
          <p>Closed issues and closed {requests} name the item author.</p>
        </div>
      </details>
    </div>
  );
}

import { GITLAB_REPO_PREFIX, type Dataset, type Event } from '../types';
import { utcTimestamp } from './timelinePage';

const DAY_MS = 86_400_000;
const MAX_WINDOW_DAYS = 90;

type ActivitySnapshot = Pick<Dataset, 'generatedAt' | 'windowDays' | 'coverage'>;

export type ActivityDay = {
  date: string;
  count: number | null;
  partial: boolean;
};

export function parseActivityDay(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
    ? value
    : null;
}

function activityWindow(snapshot: ActivitySnapshot) {
  const end = Date.parse(snapshot.generatedAt);
  const start = end - Math.min(snapshot.windowDays, MAX_WINDOW_DAYS) * DAY_MS;
  return { start, end };
}

export function buildActivityDays(snapshot: ActivitySnapshot, events: Event[]): ActivityDay[] {
  const { start, end } = activityWindow(snapshot);
  const counts = new Map<string, number>();
  for (const event of events) {
    const time = Date.parse(event.timestamp);
    if (time < start || time > end) continue;
    const date = utcTimestamp(event.timestamp).slice(0, 10);
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }

  const days: ActivityDay[] = [];
  for (let midnight = Math.floor(start / DAY_MS) * DAY_MS; midnight <= end; midnight += DAY_MS) {
    const date = new Date(midnight).toISOString().slice(0, 10);
    days.push({
      date,
      count: counts.get(date) ?? (snapshot.coverage ? 0 : null),
      partial: midnight < start || midnight + DAY_MS > end,
    });
  }
  return days;
}

export function selectActivityEvents(
  snapshot: ActivitySnapshot,
  events: Event[],
  day: string | null,
): Event[] {
  if (day === null) return events;
  const midnight = Date.parse(day);
  const { start, end } = activityWindow(snapshot);
  if (midnight > end || midnight + DAY_MS <= start) return [];
  return events.filter((event) => {
    const time = Date.parse(event.timestamp);
    return time >= start && time <= end && time >= midnight && time < midnight + DAY_MS;
  });
}

type ActivitySource = 'GitHub' | 'GitLab';

type ActorActivity = { source: ActivitySource; actor: string; count: number };

export function countActorActivity(events: Event[]): ActorActivity[] {
  const counts = new Map<string, ActorActivity>();
  for (const event of events) {
    const source = event.repo.startsWith(GITLAB_REPO_PREFIX) ? 'GitLab' : 'GitHub';
    const key = `${source}:${event.actor}`;
    const activity = counts.get(key);
    if (activity) activity.count++;
    else counts.set(key, { source, actor: event.actor, count: 1 });
  }
  return [...counts.values()].sort(
    (a, b) => a.actor.localeCompare(b.actor) || a.source.localeCompare(b.source),
  );
}

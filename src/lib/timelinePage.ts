import type { Event } from '../types';
import type { EventFilters } from './filterEvents';

export function utcTimestamp(timestamp: string): string {
  return timestamp.endsWith('Z') ? timestamp : new Date(timestamp).toISOString();
}

export function countEventsByDay(events: Event[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const event of events) {
    const day = utcTimestamp(event.timestamp).slice(0, 10);
    totals.set(day, (totals.get(day) ?? 0) + 1);
  }
  return totals;
}

type TimelineDay = { date: string; events: Event[]; shown: number; total: number };

export function timelinePage(
  events: Event[],
  totals: ReadonlyMap<string, number>,
  limit: number,
): TimelineDay[] {
  const days = new Map<string, TimelineDay>();
  for (const event of events.slice(0, limit)) {
    const date = utcTimestamp(event.timestamp).slice(0, 10);
    let day = days.get(date);
    if (!day) {
      day = { date, events: [], shown: 0, total: totals.get(date) ?? 0 };
      days.set(date, day);
    }
    day.events.push(event);
    day.shown++;
  }
  return [...days.values()];
}

export function filterKey(filters: EventFilters, day: string | null = null): string {
  const sorted = (selection: ReadonlySet<string> | null) => selection && [...selection].sort();
  return JSON.stringify([
    sorted(filters.matchingRepos),
    sorted(filters.repoSelection),
    sorted(filters.typeSelection),
    sorted(filters.actorSelection),
    day,
  ]);
}

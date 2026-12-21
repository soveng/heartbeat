import { z } from 'zod';
import {
  EventSchema,
  GITHUB_EVENT_URL,
  type Event,
  type EventType,
  type REQUEST_LIMITS,
} from '../src/types';

const actor = z.object({ login: z.string().min(1) }).nullable();
const timestamp = EventSchema.shape.timestamp;
const url = z.string().regex(GITHUB_EVENT_URL);

export const CommitSchema = z.object({
  oid: z.string().min(1),
  abbreviatedOid: z.string().min(1),
  committedDate: timestamp,
  messageHeadline: z.string(),
  url,
  author: z.object({ user: actor, name: z.string().nullable() }).nullable(),
});

export const IssueSchema = z.object({
  number: z.int().positive(),
  title: z.string(),
  url,
  createdAt: timestamp,
  closedAt: z.nullable(timestamp),
  author: actor,
});

export const PrSchema = IssueSchema.extend({
  mergedAt: z.nullable(timestamp),
  merged: z.boolean(),
  mergedBy: actor,
}).refine((pr) => pr.merged === (pr.mergedAt !== null));

export const ReleaseSchema = z.object({
  tagName: z.string().min(1),
  name: z.string().nullable(),
  url,
  isDraft: z.boolean(),
  publishedAt: z.nullable(timestamp),
  author: actor,
});

type CommitNode = z.infer<typeof CommitSchema>;
type PrNode = z.infer<typeof PrSchema>;
type IssueNode = z.infer<typeof IssueSchema>;
type ReleaseNode = z.infer<typeof ReleaseSchema>;

export type RepoActivity = {
  repo: string;
  commits: CommitNode[];
  pullRequests: PrNode[];
  issues: IssueNode[];
  releases: ReleaseNode[];
};

export const CONNECTIONS = ['commits', 'pullRequests', 'issues', 'releases'] as const;
export type Connection = (typeof CONNECTIONS)[number];
export type FetchedActivity = RepoActivity & { capped: Connection[] };
export type RepoFetchLimits = typeof REQUEST_LIMITS;

type EventInput = {
  repo: string;
  type: EventType;
  nativeId: string;
  timestamp: string;
  actor: string;
  title: string;
  url: string;
  shortId: string;
};

function makeEvent(e: EventInput): Event {
  return {
    id: `${e.repo}:${e.type}:${e.nativeId}`,
    repo: e.repo,
    type: e.type,
    timestamp: new Date(e.timestamp).toISOString(),
    actor: e.actor,
    title: e.title,
    url: e.url,
    shortId: e.shortId,
  };
}

const login = (a: z.infer<typeof actor>) => a?.login ?? 'unknown';

function commitToEvents(repo: string, n: CommitNode): Event[] {
  return [
    makeEvent({
      repo,
      type: 'commit',
      nativeId: n.oid,
      timestamp: n.committedDate,
      actor: n.author?.user?.login ?? n.author?.name ?? 'unknown',
      title: n.messageHeadline,
      url: n.url,
      shortId: n.abbreviatedOid,
    }),
  ];
}

function prToEvents(repo: string, n: PrNode): Event[] {
  const common = {
    repo,
    nativeId: String(n.number),
    title: n.title,
    url: n.url,
    shortId: `#${n.number}`,
  };
  const events: Event[] = [
    makeEvent({ ...common, type: 'pr_opened', timestamp: n.createdAt, actor: login(n.author) }),
  ];
  if (n.merged && n.mergedAt) {
    events.push(
      makeEvent({
        ...common,
        type: 'pr_merged',
        timestamp: n.mergedAt,
        actor: login(n.mergedBy ?? n.author),
      }),
    );
  } else if (n.closedAt) {
    // GitHub returns the item author for closed PRs and issues.
    events.push(
      makeEvent({ ...common, type: 'pr_closed', timestamp: n.closedAt, actor: login(n.author) }),
    );
  }
  return events;
}

function issueToEvents(repo: string, n: IssueNode): Event[] {
  const common = {
    repo,
    nativeId: String(n.number),
    title: n.title,
    url: n.url,
    shortId: `#${n.number}`,
    actor: login(n.author),
  };
  const events: Event[] = [makeEvent({ ...common, type: 'issue_opened', timestamp: n.createdAt })];
  if (n.closedAt)
    events.push(makeEvent({ ...common, type: 'issue_closed', timestamp: n.closedAt }));
  return events;
}

function releaseToEvents(repo: string, n: ReleaseNode): Event[] {
  if (n.isDraft || !n.publishedAt) return [];
  return [
    makeEvent({
      repo,
      type: 'release',
      nativeId: n.tagName,
      timestamp: n.publishedAt,
      actor: login(n.author),
      title: n.name ?? n.tagName,
      url: n.url,
      shortId: n.tagName,
    }),
  ];
}

export function repoActivityToEvents(activity: RepoActivity): Event[] {
  return [
    ...activity.commits.flatMap((n) => commitToEvents(activity.repo, n)),
    ...activity.pullRequests.flatMap((n) => prToEvents(activity.repo, n)),
    ...activity.issues.flatMap((n) => issueToEvents(activity.repo, n)),
    ...activity.releases.flatMap((n) => releaseToEvents(activity.repo, n)),
  ];
}

export function withRepo(event: Event, repo: string): Event {
  return { ...event, repo, id: repo + event.id.slice(event.repo.length) };
}

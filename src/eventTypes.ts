import type { EventType } from './types';

export type EventTypeMeta = {
  label: string;
  plural: string;
  sigil: string;
  colorClass: string;
};

export const EVENT_TYPE_META: Record<EventType, EventTypeMeta> = {
  commit: {
    label: 'commit',
    plural: 'commits',
    sigil: '*',
    colorClass: 'text-bone',
  },
  pr_opened: {
    label: 'PR opened',
    plural: 'PRs opened',
    sigil: '>',
    colorClass: 'text-sky-400',
  },
  pr_merged: {
    label: 'PR merged',
    plural: 'PRs merged',
    sigil: '@',
    colorClass: 'text-violet-400',
  },
  pr_closed: {
    label: 'PR closed',
    plural: 'PRs closed',
    sigil: 'x',
    colorClass: 'text-muted',
  },
  issue_opened: {
    label: 'issue opened',
    plural: 'issues opened',
    sigil: '!',
    colorClass: 'text-amber-400',
  },
  issue_closed: {
    label: 'issue closed',
    plural: 'issues closed',
    sigil: '~',
    colorClass: 'text-emerald-400',
  },
  release: {
    label: 'release',
    plural: 'releases',
    sigil: '#',
    colorClass: 'text-yellow-400',
  },
};

export type RequestLabel = 'PR' | 'MR' | 'PR/MR';

export function eventTypeMeta(type: EventType, requestLabel: RequestLabel = 'PR') {
  const meta = EVENT_TYPE_META[type];
  if (requestLabel === 'PR' || !type.startsWith('pr_')) return meta;
  return {
    ...meta,
    label: meta.label.replace('PR', requestLabel),
    plural: meta.plural.replace('PR', requestLabel),
  };
}

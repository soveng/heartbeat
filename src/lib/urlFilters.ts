import { parseActivityDay } from './explorer';

const selectionKeys = ['groups', 'repos', 'types', 'devs'] as const;
export type SelectionKey = (typeof selectionKeys)[number];

export type UrlFilters = Record<SelectionKey, ReadonlySet<string> | null> & {
  q: string;
  day: string | null;
};

export const emptyFilters: UrlFilters = {
  groups: null,
  repos: null,
  types: null,
  devs: null,
  q: '',
  day: null,
};

export function parseUrlFilters(search: string): UrlFilters {
  const params = new URLSearchParams(search);
  const values = (key: SelectionKey) => {
    const versionedKey = `${key}-v1`;
    const values = params.has(versionedKey)
      ? params.getAll(versionedKey)
      : params.get(key)?.split(',').filter(Boolean);
    const selection = new Set(values);
    return selection.size ? selection : null;
  };
  return {
    groups: values('groups'),
    repos: values('repos'),
    types: values('types'),
    devs: values('devs'),
    q: params.get('q') ?? '',
    day: parseActivityDay(params.get('day')),
  };
}

export function serializeUrlFilters(href: string, changes: Partial<UrlFilters>): URL {
  const url = new URL(href);
  for (const key of selectionKeys) {
    const selection = changes[key];
    if (selection === undefined) continue;
    const values = [...(selection ?? [])];
    const versionedKey = `${key}-v1`;
    url.searchParams.delete(versionedKey);
    if (values.some((value) => !value || value.includes(','))) {
      url.searchParams.delete(key);
      for (const value of values) url.searchParams.append(versionedKey, value);
    } else if (values.length) {
      url.searchParams.set(key, values.join(','));
    } else {
      url.searchParams.delete(key);
    }
  }
  if (changes.q !== undefined) {
    if (changes.q) url.searchParams.set('q', changes.q);
    else url.searchParams.delete('q');
  }
  if (changes.day !== undefined) {
    const day = parseActivityDay(changes.day);
    if (day) url.searchParams.set('day', day);
    else url.searchParams.delete('day');
  }
  return url;
}

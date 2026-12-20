const selectionKeys = ['groups', 'repos', 'types', 'devs'] as const;
export type SelectionKey = (typeof selectionKeys)[number];

export type UrlFilters = Record<SelectionKey, ReadonlySet<string> | null> & { q: string };

export const emptyFilters: UrlFilters = {
  groups: null,
  repos: null,
  types: null,
  devs: null,
  q: '',
};

export function parseUrlFilters(search: string): UrlFilters {
  const params = new URLSearchParams(search);
  const values = (key: SelectionKey) => {
    const selection = new Set(params.get(key)?.split(',').filter(Boolean));
    return selection.size ? selection : null;
  };
  return {
    groups: values('groups'),
    repos: values('repos'),
    types: values('types'),
    devs: values('devs'),
    q: params.get('q') ?? '',
  };
}

export function serializeUrlFilters(href: string, changes: Partial<UrlFilters>): URL {
  const url = new URL(href);
  for (const key of selectionKeys) {
    const selection = changes[key];
    if (selection === undefined) continue;
    if (selection?.size) url.searchParams.set(key, [...selection].join(','));
    else url.searchParams.delete(key);
  }
  if (changes.q !== undefined) {
    if (changes.q) url.searchParams.set('q', changes.q);
    else url.searchParams.delete('q');
  }
  return url;
}

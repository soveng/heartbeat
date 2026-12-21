import { useCallback, useEffect, useState } from 'react';
import {
  emptyFilters,
  parseUrlFilters,
  serializeUrlFilters,
  type SelectionKey,
  type UrlFilters,
} from './urlFilters';

export type FilterControl = {
  selected: ReadonlySet<string> | null;
  toggle: (value: string) => void;
  clear: () => void;
};

export function useUrlFilters() {
  const [filters, setFilters] = useState(() => parseUrlFilters(window.location.search));

  useEffect(() => {
    const restore = () => setFilters(parseUrlFilters(window.location.search));
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  const update = useCallback((changes: Partial<UrlFilters>) => {
    const url = serializeUrlFilters(window.location.href, changes);
    window.history.replaceState(window.history.state, '', url);
    setFilters((previous) => ({ ...previous, ...changes }));
  }, []);

  const toggle = (key: SelectionKey, value: string) => {
    const next = new Set(filters[key]);
    if (!next.delete(value)) next.add(value);
    update({ [key]: next.size ? next : null });
  };

  const control = (key: SelectionKey): FilterControl => ({
    selected: filters[key],
    toggle: (value) => toggle(key, value),
    clear: () => update({ [key]: null }),
  });

  return {
    filters,
    control,
    update,
    reset: () => update(emptyFilters),
  };
}

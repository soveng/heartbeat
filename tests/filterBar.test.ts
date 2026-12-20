import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FilterBar } from '../src/components/FilterBar';
import type { FilterControl } from '../src/lib/useUrlFilters';

function filterControl(): FilterControl {
  return {
    selected: null,
    toggle() {},
    clear() {},
  };
}

describe('FilterBar', () => {
  test('renders SovEng group filters without legacy brand copy', () => {
    const html = renderToStaticMarkup(
      React.createElement(FilterBar, {
        repos: ['soveng/website'],
        filteredRepos: ['soveng/website'],
        groups: { soveng: ['soveng/website'] },
        groupFilter: filterControl(),
        repoFilter: filterControl(),
        typeFilter: filterControl(),
        actorFilter: filterControl(),
        repoQuery: '',
        setRepoQuery() {},
        resetFilters() {},
      }),
    );

    expect(html).toContain('group:');
    expect(html).toContain('Sovereign Engineering');
    expect(html).not.toContain(['Open', 'Sats'].join(''));
  });
});

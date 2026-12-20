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
  test('labels search and keeps repo results collapsed while a query is active', () => {
    const html = renderToStaticMarkup(
      React.createElement(FilterBar, {
        filteredRepos: ['soveng/website'],
        duplicateRepoNames: new Set<string>(),
        reposExpanded: false,
        setReposExpanded() {},
        groups: { soveng: ['soveng/website'] },
        groupFilter: filterControl(),
        repoFilter: filterControl(),
        typeFilter: filterControl(),
        actorFilter: filterControl(),
        repoQuery: 'web',
        setRepoQuery() {},
      }),
    );

    expect(html).toContain('group:');
    expect(html).toContain('role="search" aria-label="Repositories"');
    expect(html).toContain('for="repo-search"');
    expect(html).toContain('>Search repos</label>');
    expect(html).toContain('aria-label="Clear search"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('show 1 matching repo');
    expect(html).not.toContain('Filter by repository soveng/website');
  });
});

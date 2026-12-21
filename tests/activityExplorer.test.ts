import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActivityExplorer } from '../src/components/ActivityExplorer';
import { ExportButton } from '../src/components/ExportButton';
import { emptyFilters } from '../src/lib/urlFilters';
import type { Dataset } from '../src/types';

const legacy: Dataset = {
  generatedAt: '2026-04-01T12:00:00Z',
  windowDays: 90,
  repos: [],
  groups: {},
  events: [],
};

function renderExplorer(day: string | null) {
  return renderToStaticMarkup(
    createElement(ActivityExplorer, {
      data: legacy,
      matchingEvents: [],
      selectedEvents: [],
      day,
      setDay: () => {},
    }),
  );
}

test('keeps the explorer compact until opened and exposes UTC counts in one native select', () => {
  expect(renderExplorer(null)).not.toContain('<select');
  const html = renderExplorer('2026-04-01');
  expect(html.match(/<select/g)).toHaveLength(1);
  expect(html).not.toContain('<button');
  expect(html).toContain(
    'value="2026-04-01" selected="">2026-04-01 · coverage unknown · partial day',
  );
});

test('preserves requested days outside the window as unknown', () => {
  expect(renderExplorer('2026-04-02')).toContain(
    'value="2026-04-02" selected="">2026-04-02 · outside explorer window · coverage unknown',
  );
});

test('allows a quiet snapshot export and disables export when data is unavailable', () => {
  const button = (data: Dataset | null) =>
    renderToStaticMarkup(createElement(ExportButton, { data, events: [], filters: emptyFilters }));
  expect(button(null)).toContain('disabled=""');
  expect(button(legacy)).not.toContain('disabled=""');
});

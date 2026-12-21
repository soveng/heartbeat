import { createFilteredExport, filteredExportFilename } from '../lib/exportEvents';
import type { UrlFilters } from '../lib/urlFilters';
import type { Dataset, Event } from '../types';

export function ExportButton({
  data,
  events,
  filters,
}: {
  data: Dataset | null;
  events: Event[];
  filters: UrlFilters;
}) {
  const download = () => {
    if (!data) return;
    const exportedAt = new Date();
    const contents = createFilteredExport(data, events, filters, exportedAt);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(contents, null, 2) + '\n'], {
        type: 'application/json',
      }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = filteredExportFilename(exportedAt);
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  return (
    <button
      type="button"
      disabled={!data}
      onClick={download}
      className="shrink-0 rounded border border-rule px-2 py-1 text-bone enabled:hover:border-bone disabled:text-muted"
    >
      Export JSON
    </button>
  );
}

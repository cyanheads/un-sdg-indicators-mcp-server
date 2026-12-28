/**
 * @fileoverview Raw notices for answers that depend on the catalogue.
 * @module mcp-server/tools/catalog-notices
 */
import { getCatalogService } from '@/services/sdg/catalog.js';
import { listOf } from '@/services/sdg/english.js';
import type { Catalog } from '@/services/sdg/types.js';

/** The timestamp belongs to the copy that determined the answer, even after another refresh. */
export function expiredNotice(copy: Catalog): string | undefined {
  if (!getCatalogService().isExpired(copy)) return;
  return `The series list and coverage were read from UNdata on ${new Date(copy.loadedAt).toISOString()}, structure version ${copy.version}, and could not be refreshed. Figures are read separately.`;
}

/** A missing link can explain a missing series, never a missing figure in a known series. */
export function missingLinksNotice(
  copy: Catalog,
  indicators: readonly string[],
): string | undefined {
  if (!copy.unreadReports.length || !indicators.length) return;
  const missing = new Set(indicators);
  for (const info of copy.series.values()) {
    if (info.state === 'published') for (const id of info.indicators) missing.delete(id);
    if (!missing.size) return;
  }
  return `The metadata reports for ${listOf(copy.unreadReports)} could not be read. These published series may belong to ${listOf([...missing])}. Call sdg_query_data with the series codes directly.`;
}

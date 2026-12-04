import type { Load } from '@/types/loads';
import { getDatasetBounds, shipmentDate } from '@/lib/comparison';

export interface HistorySplit {
  /** Loads from the Turvo API sync: the dataset (counts, data quality, cash flow, notifications). */
  synced: Load[];
  /** Every load imported from a historical Turvo CSV (Settings → Historical data). */
  history: Load[];
  /** The imported loads that are actually used: only dates before the API data starts. */
  usableHistory: Load[];
  /** What date ranges and comparisons read from: synced loads + usable history. */
  periodLoads: Load[];
  /** First date with API data (YYYY-MM-DD), or '' if there's none. */
  apiStart: string;
}

/**
 * Keeps imported CSV history separate from the Turvo API data:
 * - Wherever the API has data (from its first date on), only API loads are used, so this year's
 *   numbers always come from the API even if the CSV also has some of those days.
 * - Before that date, the CSV fills in — e.g. "same period last year" or a 2025 date range.
 * - Dataset-level numbers (load counts, data quality) use the API loads only.
 * When there are no API loads at all (a browser-only CSV upload), the CSV is the dataset.
 */
export function splitHistory(loads: Load[]): HistorySplit {
  const synced = loads.filter(l => l.serviceSource !== 'csv');
  const history = loads.filter(l => l.serviceSource === 'csv');
  if (synced.length === 0) {
    return { synced: loads, history: [], usableHistory: [], periodLoads: loads, apiStart: '' };
  }
  const apiStart = getDatasetBounds(synced).min;
  const usableHistory = apiStart
    ? history.filter(l => { const d = shipmentDate(l); return !!d && d < apiStart; })
    : history;
  return { synced, history, usableHistory, periodLoads: [...synced, ...usableHistory], apiStart };
}
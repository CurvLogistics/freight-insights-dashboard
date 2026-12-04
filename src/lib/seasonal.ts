import type { Load } from '@/types/loads';
import { aggregate, businessToday, selectLoads, type Agg, type Filters, type ViewMode } from '@/lib/filters';
import { getDatasetBounds, type DateRange } from '@/lib/comparison';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based

/** "2026-11" → "November 2026". */
export const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

export interface SeasonalComparison {
  month: string;          // "2026-11"
  lastYearMonth: string;  // "2025-11"
  /** This year's dates (cut at today for the current month). */
  range: DateRange;
  /** The same days one year earlier. */
  lastYearRange: DateRange;
  /** True for the month we're in: compares month-to-date with the same days last year. */
  toDate: boolean;
  cur: Agg;
  prev: Agg;
  /** False when last year's dates start before our data does (numbers would be too low). */
  lastYearCovered: boolean;
}

/** Months that have data, newest first, e.g. ["2026-12", "2026-11", …, "2025-11"]. */
export function monthsWithData(loads: Load[]): string[] {
  const { min, max } = getDatasetBounds(loads);
  if (!min || !max) return [];
  const out: string[] = [];
  let y = Number(max.slice(0, 4)), m = Number(max.slice(5, 7));
  const stop = min.slice(0, 7);
  for (;;) {
    const key = `${y}-${pad(m)}`;
    out.push(key);
    if (key <= stop) break;
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}

/**
 * One calendar month vs the same month a year earlier (e.g. November 2026 vs November 2025),
 * with every toolbar filter except the date range. For the current month it compares
 * month-to-date with the same days last year, so a half-finished month isn't compared with a full one.
 */
export function compareMonth(
  loads: Load[], filters: Filters, viewMode: ViewMode, month: string, today = businessToday(),
): SeasonalComparison {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  const start = `${month}-01`;
  const fullEnd = `${month}-${pad(lastDayOf(y, m))}`;
  const toDate = today >= start && today <= fullEnd;
  const end = toDate ? today : fullEnd;
  const lyMonth = `${y - 1}-${pad(m)}`;
  // Same day numbers last year (Feb 29 → Feb 28).
  const lyEndDay = Math.min(Number(end.slice(8, 10)), lastDayOf(y - 1, m));
  const lastYearRange = { start: `${lyMonth}-01`, end: `${lyMonth}-${pad(lyEndDay)}` };
  const { min } = getDatasetBounds(loads);
  return {
    month, lastYearMonth: lyMonth, range: { start, end }, lastYearRange, toDate,
    cur: aggregate(selectLoads(loads, filters, { start, end }, viewMode)),
    prev: aggregate(selectLoads(loads, filters, lastYearRange, viewMode)),
    lastYearCovered: !!min && min <= lastYearRange.start,
  };
}

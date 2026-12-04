import type { Load } from '@/types/loads';
import { formatUSDate, toBusinessDate } from '@/lib/dates';

export type ComparisonMode = 'prior' | 'yoy';

export interface DateRange { start: string; end: string }

export interface ComparisonWindow {
  /** Inclusive comparison range (YYYY-MM-DD). */
  range: DateRange | null;
  /** True when synced data covers the whole comparison range. */
  covered: boolean;
  /** Earliest shipment date we have, YYYY-MM-DD ('' when no data). */
  dataStart: string;
  /** Plain-English reason when not covered (shown in the UI). */
  reason: string | null;
  /**
   * Set when the window is NOT fully covered but at least MIN_PARTIAL_COVERAGE of its days are.
   * Headline KPI totals can then compare against the synced days scaled up to the full length,
   * instead of showing no comparison at all (e.g. Rolling 90 when history is 4 days short).
   */
  partial: PartialComparison | null;
  /**
   * Same period last year only: the part of the selected range whose last-year dates ARE in our
   * data (e.g. Rolling 90 from 09/05 → 11/01–12/03 when history starts 11/01 last year). null if none.
   */
  coveredPart: DateRange | null;
}

export interface PartialComparison {
  /** The synced part of the comparison window (dataStart..range.end). */
  range: DateRange;
  coveredDays: number;
  totalDays: number;
  /** Multiply summed metrics (loads, revenue, profit) by this; never ratios like margin %. */
  scale: number;
}

/** Below this share of synced days we don't compare at all — the estimate would be too rough. */
export const MIN_PARTIAL_COVERAGE = 0.8;

const DAY_MS = 86_400_000;

function toMs(d: string) {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}
function toISO(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}
/** Inclusive day count of a range. */
export function daysIn(r: DateRange) {
  return Math.round((toMs(r.end) - toMs(r.start)) / DAY_MS) + 1;
}
function shiftYears(d: string, years: number) {
  const dt = new Date(toMs(d));
  // Feb 29 -> Feb 28 in non-leap years instead of rolling into March
  const target = new Date(Date.UTC(dt.getUTCFullYear() + years, dt.getUTCMonth(), 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(dt.getUTCDate(), lastDay));
  return toISO(target.getTime());
}

/** Same rule as filters.shipDate: pickup (else delivery) date, UTC timestamps moved to the US business day. */
export const shipmentDate = (l: Pick<Load, 'scheduledPickupDate' | 'pickupDate' | 'deliveryDate'>) =>
  toBusinessDate(l.scheduledPickupDate || l.pickupDate || l.deliveryDate);

/** Earliest / latest shipment date in the dataset. */
export function getDatasetBounds(loads: Load[]): { min: string; max: string } {
  let min = '', max = '';
  for (const l of loads) {
    const d = shipmentDate(l);
    if (!d) continue;
    if (!min || d < min) min = d;
    if (!max || d > max) max = d;
  }
  return { min, max };
}

/**
 * The single source of truth for "compare against" windows, used by every page.
 * - prior: the same number of days immediately before the current range
 * - yoy:   the same calendar dates one year earlier
 * Both are inclusive on both ends, like the current range.
 */
export function getComparisonRange(current: DateRange, mode: ComparisonMode): DateRange | null {
  if (!current.start || !current.end || current.end < current.start) return null;
  if (mode === 'yoy') return { start: shiftYears(current.start, -1), end: shiftYears(current.end, -1) };
  const startMs = toMs(current.start);
  const days = daysIn(current);
  const prevEnd = startMs - DAY_MS;
  return { start: toISO(prevEnd - (days - 1) * DAY_MS), end: toISO(prevEnd) };
}

/**
 * Comparison range + whether we actually have data for it. We never compare
 * against a partially-synced window: before, the range was silently clamped to
 * the first synced day, so "same period last year" compared a full period to a
 * few days (or nothing) and the % changes were meaningless.
 * Exception: when ≥ MIN_PARTIAL_COVERAGE of the days are synced, `partial` says how to
 * compare headline totals against those days scaled to full length (see DataContext.kpiPrev).
 */
export function getComparisonWindow(current: DateRange, mode: ComparisonMode, rawLoads: Load[]): ComparisonWindow {
  const range = getComparisonRange(current, mode);
  const { min } = getDatasetBounds(rawLoads);
  if (!range) return { range: null, covered: false, dataStart: min, reason: 'Pick a valid date range to compare.', partial: null, coveredPart: null };
  if (!min) return { range, covered: false, dataStart: min, reason: 'No synced data yet.', partial: null, coveredPart: null };
  if (range.start < min) {
    const label = mode === 'yoy' ? 'Same period last year' : 'Prior period';
    const totalDays = daysIn(range);
    const coveredDays = range.end >= min ? daysIn({ start: min, end: range.end }) : 0;
    const partial: PartialComparison | null = coveredDays / totalDays >= MIN_PARTIAL_COVERAGE
      ? { range: { start: min, end: range.end }, coveredDays, totalDays, scale: totalDays / coveredDays }
      : null;
    const hasHistory = rawLoads.some(l => l.serviceSource === 'csv');
    // Year over year: the part of the selected range whose last-year dates we do have.
    const firstCovered = shiftYears(min, 1);
    const coveredPart = mode === 'yoy' && firstCovered <= current.end
      ? { start: firstCovered > current.start ? firstCovered : current.start, end: current.end }
      : null;
    return {
      range, covered: false, dataStart: min, partial, coveredPart,
      reason: `${label} (${formatUSDate(range.start)}–${formatUSDate(range.end)}) starts before our data (${formatUSDate(min)}). ` +
        (mode !== 'yoy'
          ? 'Pick a shorter date range or import older history in Settings.'
          : hasHistory
            ? `Our imported history only goes back to ${formatUSDate(min)}, so year over year works for dates from ${formatUSDate(firstCovered)} on. For longer ranges, import an older Turvo export in Settings.`
            : 'Turvo’s API only returns the last 180 days — import a historical Turvo export in Settings to enable year-over-year.'),
    };
  }
  return { range, covered: true, dataStart: min, reason: null, partial: null, coveredPart: null };
}

export function inRange(l: Load, r: DateRange) {
  const d = shipmentDate(l);
  return !!d && d >= r.start && d <= r.end;
}
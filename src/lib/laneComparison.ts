import type { DateRange } from '@/lib/comparison';
import { addDays, businessToday } from '@/lib/filters';

/**
 * Lane Comparison picks its own two date ranges (RPT-09), separate from the page's
 * comparison setting. Weeks are calendar weeks, Monday to Sunday.
 */
export type LaneComparePreset = 'lastWeek' | 'thisWeek' | 'last30' | 'last90' | 'lastQuarter' | 'custom';

export const LANE_COMPARE_PRESETS: { value: LaneComparePreset; label: string }[] = [
  { value: 'lastWeek', label: 'Last week vs week before (Mon–Sun)' },
  { value: 'thisWeek', label: 'This week so far vs last week' },
  { value: 'last30', label: 'Last 30 days vs 30 days before' },
  { value: 'last90', label: 'Last 90 days vs 90 days before' },
  { value: 'lastQuarter', label: 'Last quarter vs quarter before' },
  { value: 'custom', label: 'Custom dates' },
];

export interface LaneCompareRanges { a: DateRange; b: DateRange }

/** Monday of the week that contains `d` (YYYY-MM-DD). */
export function mondayOf(d: string): string {
  const day = new Date(d + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
  return addDays(d, -((day + 6) % 7));
}

/** First day of the calendar quarter that contains `d` (Jan 1, Apr 1, Jul 1 or Oct 1). */
function quarterStart(d: string): string {
  const month = Number(d.slice(5, 7));
  const qMonth = Math.floor((month - 1) / 3) * 3 + 1;
  return `${d.slice(0, 4)}-${String(qMonth).padStart(2, '0')}-01`;
}

/** The full calendar quarter that ends the day before `qStart` (a quarter's first day). */
function quarterBefore(qStart: string): DateRange {
  const end = addDays(qStart, -1);
  return { start: quarterStart(end), end };
}

/**
 * a = the period being looked at, b = the period it is compared with.
 * - lastWeek: last full Mon–Sun week vs the Mon–Sun week before it.
 * - thisWeek: Monday of this week up to yesterday vs the same weekdays last week, so both
 *   sides cover the same number of days. Today is left out: its loads have no carrier cost yet.
 *   On a Monday there is no finished day this week yet, so it falls back to lastWeek.
 * - last30 / last90: rolling days ending yesterday vs the same number of days right before.
 * - lastQuarter: last full calendar quarter vs the quarter before it.
 */
export function laneCompareRanges(preset: Exclude<LaneComparePreset, 'custom'>, today = businessToday()): LaneCompareRanges {
  // Rolling 30 / 90 days: ending yesterday (today has no carrier cost yet), vs the same number of days right before.
  if (preset === 'last30' || preset === 'last90') {
    const days = preset === 'last30' ? 30 : 90;
    const end = addDays(today, -1);
    const start = addDays(end, -(days - 1));
    return { a: { start, end }, b: { start: addDays(start, -days), end: addDays(start, -1) } };
  }
  // Last full calendar quarter (Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec) vs the quarter before it.
  if (preset === 'lastQuarter') {
    const a = quarterBefore(quarterStart(today));
    const b = quarterBefore(a.start);
    return { a, b };
  }
  const thisMonday = mondayOf(today);
  if (preset === 'thisWeek' && today > thisMonday) {
    const yesterday = addDays(today, -1);
    return {
      a: { start: thisMonday, end: yesterday },
      b: { start: addDays(thisMonday, -7), end: addDays(yesterday, -7) },
    };
  }
  const lastMonday = addDays(thisMonday, -7);
  return {
    a: { start: lastMonday, end: addDays(lastMonday, 6) },
    b: { start: addDays(lastMonday, -7), end: addDays(lastMonday, -1) },
  };
}
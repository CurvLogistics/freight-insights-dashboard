import type { Load } from '@/types/loads';
import { getDatasetBounds, shipmentDate } from '@/lib/comparison';
import { isActiveLoad } from '@/lib/computeLoads';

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
  const usableHistory = attributeBrokers(
    apiStart ? history.filter(l => { const d = shipmentDate(l); return !!d && d < apiStart; }) : history,
    synced,
  );
  return { synced, history, usableHistory, periodLoads: [...synced, ...usableHistory], apiStart };
}

/** How sure we must be before giving an imported load (no sales rep) to a person. */
export const ATTRIBUTION = { minLoads: 3, minShare: 0.8 };

const norm = (s?: string) => (s ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
const LEVELS: ((l: Load) => string)[] = [
  // Same customer on the same lane, then same customer between the same states, then same customer.
  l => `${norm(l.customerName)}|${norm(l.originCity)},${norm(l.originState)}>${norm(l.destinationCity)},${norm(l.destinationState)}`,
  l => `${norm(l.customerName)}|${norm(l.originState)}>${norm(l.destinationState)}`,
  l => norm(l.customerName),
];
const hasPerson = (b?: string) => !!b && b.trim() !== '' && b.trim().toLowerCase() !== 'unassigned';

/**
 * Turvo's historical export shows "TurvoBot" instead of the sales rep on most older loads, so
 * per-person year-over-year would be empty. For each imported load with no person, use whoever
 * handles that customer + lane today (Turvo API loads) — but only when one person runs at least
 * 80% of at least 3 such loads. Tested on this year's loads, that picks the right person ~96% of
 * the time. Loads that don't meet the bar stay unassigned. Marked `brokerEstimated`.
 */
export function attributeBrokers(history: Load[], synced: Load[]): Load[] {
  const maps = LEVELS.map(() => new Map<string, Map<string, number>>());
  for (const l of synced) {
    if (!isActiveLoad(l) || !hasPerson(l.broker) || !l.customerName) continue;
    LEVELS.forEach((key, i) => {
      const k = key(l);
      const m = maps[i].get(k) ?? new Map<string, number>();
      m.set(l.broker!.trim(), (m.get(l.broker!.trim()) ?? 0) + 1);
      maps[i].set(k, m);
    });
  }
  return history.map(l => {
    if (hasPerson(l.broker) || !l.customerName) return l;
    for (let i = 0; i < LEVELS.length; i++) {
      const m = maps[i].get(LEVELS[i](l));
      if (!m) continue;
      let total = 0, top = '', topN = 0;
      for (const [b, n] of m) { total += n; if (n > topN) { top = b; topN = n; } }
      if (total >= ATTRIBUTION.minLoads && topN / total >= ATTRIBUTION.minShare) {
        return { ...l, broker: top, brokerEstimated: true };
      }
    }
    return l;
  });
}

/** Shown wherever one person's numbers include estimated imported loads. */
export const ESTIMATED_PERSON_NOTE =
  'Turvo’s export shows “TurvoBot” instead of the sales rep on most older loads, so those loads are given to whoever runs that customer and lane today (right about 96% of the time when tested on this year’s loads). Loads that couldn’t be matched aren’t counted for anyone. Team totals are exact.';

/** How many of these loads had their person estimated. */
export const countEstimated = (loads: Pick<Load, 'brokerEstimated'>[]) => loads.filter(l => l.brokerEstimated).length;

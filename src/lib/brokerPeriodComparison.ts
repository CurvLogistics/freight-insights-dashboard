import type { Load, ComputedLoad } from '@/types/loads';
import { getComparisonWindow, getDatasetBounds, type DateRange, type ComparisonMode } from '@/lib/comparison';
import {
  aggregate, customerOf, getPresetRange, ownerOf, selectLoads, businessYesterday,
  type Agg, type Filters, type ViewMode,
} from '@/lib/filters';

/** The two fixed comparisons shown when you open a person on Productivity. */
export type PeriodKind = 'rolling30' | 'ytd';

export const PERIOD_LABEL: Record<PeriodKind, { current: string; previous: string }> = {
  rolling30: { current: 'Last 30 days', previous: 'Previous 30 days' },
  ytd: { current: 'Year to date', previous: 'Same period last year' },
};

const MODE: Record<PeriodKind, ComparisonMode> = { rolling30: 'prior', ytd: 'yoy' };

export interface CustomerComparisonRow {
  name: string;
  cur: Agg;
  prev: Agg;
  /** Only in the current period / only in the previous one. */
  status: 'new' | 'lost' | 'both';
}

export interface BrokerPeriodComparison {
  kind: PeriodKind;
  current: DateRange;
  previous: DateRange | null;
  /** False when synced data doesn't reach back to the start of the previous period. */
  covered: boolean;
  reason: string | null;
  /** Earliest synced shipment date. When it's after current.start, the current period is only partly covered. */
  dataStart: string;
  cur: Agg;
  prev: Agg;
  customers: CustomerComparisonRow[];
}

/**
 * One broker's numbers for a fixed window (rolling 30 days or YTD, both ending yesterday) against the
 * previous window, overall and per customer. The page's date range is ignored on purpose; every other
 * filter (teams, equipment, search) and the Booked/Locked toggle still apply, same as the rest of the app.
 */
export function brokerPeriodComparison(
  raw: Load[], filters: Filters, viewMode: ViewMode, broker: string, kind: PeriodKind, end = businessYesterday(),
): BrokerPeriodComparison {
  const current = getPresetRange(kind, end)!;
  const win = getComparisonWindow(current, MODE[kind], raw);
  // Ignore the toolbar's broker filter: we always want this person's loads.
  const f: Filters = { ...filters, owners: [] };
  const mine = (ls: ComputedLoad[]) => ls.filter(l => ownerOf(l) === broker);

  const curLoads = mine(selectLoads(raw, f, current, viewMode));
  const prevLoads = win.covered && win.range ? mine(selectLoads(raw, f, win.range, viewMode)) : [];

  return {
    kind, current, previous: win.range, covered: win.covered, reason: win.reason, dataStart: win.dataStart,
    ...compareLoads(curLoads, prevLoads),
  };
}

export interface BrokerRangeComparison {
  current: DateRange;
  previous: DateRange;
  /** Earliest synced shipment date. */
  dataStart: string;
  /** False when the comparison period starts before synced data, so its numbers are incomplete. */
  previousComplete: boolean;
  cur: Agg;
  prev: Agg;
  customers: CustomerComparisonRow[];
}

/**
 * One broker's numbers for any two date ranges the user picks (Productivity → "Compare dates").
 * Same rules as brokerPeriodComparison: the toolbar's people filter is ignored (we want this person),
 * every other filter and the Booked/Locked toggle still apply. The ranges can differ in length.
 */
export function brokerRangeComparison(
  raw: Load[], filters: Filters, viewMode: ViewMode, broker: string, current: DateRange, previous: DateRange,
): BrokerRangeComparison {
  const f: Filters = { ...filters, owners: [] };
  const mine = (ls: ComputedLoad[]) => ls.filter(l => ownerOf(l) === broker);
  const { min } = getDatasetBounds(raw);
  return {
    current, previous, dataStart: min, previousComplete: !!min && previous.start >= min,
    ...compareLoads(mine(selectLoads(raw, f, current, viewMode)), mine(selectLoads(raw, f, previous, viewMode))),
  };
}

/** Totals for both periods plus a per-customer comparison (new / lost / both). */
function compareLoads(curLoads: ComputedLoad[], prevLoads: ComputedLoad[]): { cur: Agg; prev: Agg; customers: CustomerComparisonRow[] } {
  const byCustomer = (ls: ComputedLoad[]) => {
    const m = new Map<string, ComputedLoad[]>();
    for (const l of ls) { const k = customerOf(l); const a = m.get(k); if (a) a.push(l); else m.set(k, [l]); }
    return m;
  };
  const curBy = byCustomer(curLoads);
  const prevBy = byCustomer(prevLoads);

  const customers: CustomerComparisonRow[] = [...new Set([...curBy.keys(), ...prevBy.keys()])]
    .map(name => {
      const c = curBy.get(name) ?? [];
      const p = prevBy.get(name) ?? [];
      return {
        name,
        cur: aggregate(c),
        prev: aggregate(p),
        status: (!p.length ? 'new' : !c.length ? 'lost' : 'both') as CustomerComparisonRow['status'],
      };
    })
    .sort((a, b) => b.cur.revenue - a.cur.revenue || b.prev.revenue - a.prev.revenue);

  return { cur: aggregate(curLoads), prev: aggregate(prevLoads), customers };
}

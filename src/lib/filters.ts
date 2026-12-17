import type { Load, ComputedLoad } from '@/types/loads';
import { computeLoad, isActiveLoad, hasFinancials, finRev, finCost } from './computeLoads.js';
import type { DateRange } from '@/lib/comparison';
import { BUSINESS_TZ, toBusinessDate } from './dates.js';
import { pickupRegionOf, deliveryRegionOf } from './regions.js';

export type TimeframePreset = 'rolling7' | 'rolling30' | 'rolling90' | 'mtd' | 'qtd' | 'ytd' | 'custom';
export type ViewMode = 'booked' | 'locked';

export interface Filters {
  dateRange: DateRange;
  excludedTeams: string[];
    /** Brokers to include (combined totals). Empty = whole team. */
  owners: string[];
  equipmentType: string;
  search: string;
  /** Pickup region (lib/regions.ts), or 'all' / missing for every place. */
  pickupRegion?: string;
  /** Delivery region, or 'all' / missing for every place. */
  deliveryRegion?: string;
}

/** "Yesterday" and every load's ship date are decided in this time zone (see lib/dates.ts). */
export { BUSINESS_TZ };

const DAY_MS = 86_400_000;
const toMs = (d: string) => { const [y, m, day] = d.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, day); };
const toISO = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => toISO(toMs(d) + n * DAY_MS);
export const daysInRange = (r: DateRange) => Math.round((toMs(r.end) - toMs(r.start)) / DAY_MS) + 1;

export function businessToday(now = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export const businessYesterday = (now = new Date()) => addDays(businessToday(now), -1);
/** Midnight UTC of the current business day — use for "days  since" math against YYYY-MM-DD dates. */
export const businessTodayDate = (now = new Date()) => new Date(businessToday(now) + 'T00:00:00Z');

/** All presets end yesterday (last full US day). Rolling 30 = 30 full days. Pure UTC math, no local-time drift. */
export function getPresetRange(preset: TimeframePreset, end = businessYesterday()): DateRange | null {
  const [y, m] = end.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  switch (preset) {
    case 'rolling7': return { start: addDays(end, -6), end };
    case 'rolling30': return { start: addDays(end, -29), end };
    case 'rolling90': return { start: addDays(end, -89), end };
    case 'mtd': return { start: `${y}-${pad(m)}-01`, end };
    case 'qtd': return { start: `${y}-${pad(Math.floor((m - 1) / 3) * 3 + 1)}-01`, end };
    case 'ytd': return { start: `${y}-01-01`, end };
    default: return null;
  }
}

export const teamOf = (l: Pick<Load, 'team'>) => l.team?.trim() || 'Unassigned';
export const ownerOf = (l: Pick<Load, 'broker'>) => l.broker?.trim() || 'Unassigned';
/**
 * The date a load counts on, in Booked AND Locked view: pickup date, or delivery date if there is no pickup.
 * UTC timestamps are converted to the US business day (BUSINESS_TZ) so loads near midnight don't
 * land on the wrong day — the usual cause of an off-by-one versus Turvo's Shipment Summary.
 */
export const shipDate = (l: Pick<Load, 'scheduledPickupDate' | 'pickupDate' | 'deliveryDate'>) =>
  toBusinessDate(l.scheduledPickupDate || l.pickupDate || l.deliveryDate);

/** What the Booked / Locked toggle means. Shown as a tooltip next to the toggle. */
export const VIEW_MODE_HELP =
  'Both views filter by the scheduled pickup date, as in Turvo\'s Shipment Summary (actual pickup or delivery date if none is scheduled) — not the date the load was booked. Canceled and draft loads are excluded. ' +
  'Revenue and carrier spend are the rates on the load in Turvo (booked rates), not invoice amounts. ' +
  'Booked = every load scheduled to pick up in the period; its rates can still change. Locked = only the loads whose financials are final: ' +
  'status Ready for Billing or Completed, or a ready-to-bill date in Turvo.';
/**
 * Click-to-filter on the Executive Overview (a customer, broker or lane row).
 * One matcher so the KPIs, charts and Business Intelligence all apply it the same way.
 */
export type Focus = { type: 'customer' | 'broker' | 'lane'; value: string } | null;
export const customerOf = (l: Pick<Load, 'customerName'>) => l.customerName?.trim() || 'Unknown';

/**
 * Who is billed on a load and how much. A load billed to 2+ customers in Turvo (split billing)
 * returns one entry per customer with that customer's amount; share = its part of the load's revenue.
 * Any other load returns its one customer with the whole revenue (share 1).
 */
export function customerShares(l: Pick<Load, 'customerName' | 'customers' | 'revenue'>): { name: string; revenue: number; share: number }[] {
  const parts = (l.customers ?? []).filter(c => c.name?.trim());
  if (parts.length < 2) return [{ name: customerOf(l), revenue: l.revenue ?? 0, share: 1 }];
  const total = parts.reduce((s, c) => s + (c.revenue || 0), 0);
  return parts.map(c => ({ name: c.name.trim(), revenue: c.revenue || 0, share: total ? (c.revenue || 0) / total : 1 / parts.length }));
}

/** The part of a load that belongs to one customer: its billed revenue, and carrier cost split by the same share. */
export function customerPart<T extends Load>(l: T, s: { name: string; revenue: number; share: number }): T {
  if (s.share === 1) return l;
  const gp = (l as { grossProfit?: number }).grossProfit;
  return {
    ...l, customerName: s.name, revenue: s.revenue,
    carrierCost: l.carrierCost != null ? l.carrierCost * s.share : l.carrierCost,
    ...(gp != null ? { grossProfit: gp * s.share } : {}),
  };
}

/** Group loads by customer. Split-billed loads go to every customer on them, each with its own part. */
export function splitByCustomer<T extends Load>(ls: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const l of ls) {
    for (const s of customerShares(l)) {
      const arr = m.get(s.name);
      const part = customerPart(l, s);
      if (arr) arr.push(part); else m.set(s.name, [part]);
    }
  }
  return m;
}

/** Apply a click-filter. A customer filter keeps only that customer's part of split-billed loads. */
export function applyFocus<T extends ComputedLoad>(ls: T[], focus: Focus): T[] {
  if (!focus) return ls;
  if (focus.type !== 'customer') return ls.filter(l => matchesFocus(l, focus));
  const out: T[] = [];
  for (const l of ls) {
    const s = customerShares(l).find(c => c.name === focus.value);
    if (s) out.push(customerPart(l, s));
  }
  return out;
}

export function matchesFocus(l: ComputedLoad, focus: Focus): boolean {
  if (!focus) return true;
  if (focus.type === 'customer') return customerShares(l).some(c => c.name === focus.value);
  if (focus.type === 'broker') return ownerOf(l) === focus.value;
  return l.lane === focus.value;
}

/**
 * Rank tables hide entities with too few loads to be meaningful. A fixed 10 emptied every
 * table on short ranges (Oct 1–7 had 13 loads in total), so the bar scales with the range.
 */
/**
 * Customers show from 2 loads, whatever the range: most customers ship a few loads a month, and a
 * higher bar left only Farmers Best in Top Customers (Green Point had 2). Used by Top Customers
 * (Executive Overview) and as the Customer Scorecard's default "Min loads".
 */
export const MIN_CUSTOMER_LOADS = 2;
export const minRankLoads = (r: DateRange) => (daysInRange(r) >= 28 ? 10 : daysInRange(r) >= 14 ? 5 : 2);
/** Every non-date filter. Used for the current AND comparison period, on every page. */
export function matchesFilters(l: Load, f: Filters): boolean {
  if (!isActiveLoad(l)) return false;
  if (f.excludedTeams.includes(teamOf(l))) return false;
  if (f.owners.length > 0 && !f.owners.includes(ownerOf(l))) return false;
  if (f.equipmentType !== 'all' && l.equipmentType !== f.equipmentType) return false;
  if (f.pickupRegion && f.pickupRegion !== 'all' && pickupRegionOf(l) !== f.pickupRegion) return false;
  if (f.deliveryRegion && f.deliveryRegion !== 'all' && deliveryRegionOf(l) !== f.deliveryRegion) return false;
  if (f.search) {
    const s = f.search.toLowerCase();
    const hit = [l.loadId, l.customerName, l.carrierName, l.broker, l.originCity, l.originState, l.destinationCity, l.destinationState,
      ...(l.customers ?? []).map(c => c.name), ...(l.carriers ?? []).map(c => c.name)]
      .some(v => v?.toLowerCase().includes(s));
    if (!hit) return false;
  }
  return true;
}

/** Loads with no date are excluded (RPT-29). */
export function inDateRange(l: Load, r: DateRange): boolean {
  const d = shipDate(l);
  return !!d && d >= r.start && d <= r.end;
}

export function selectLoads(raw: Load[], f: Filters, range: DateRange, viewMode: ViewMode): ComputedLoad[] {
  return raw
    .filter(l => matchesFilters(l, f) && inDateRange(l, range))
    .map(computeLoad)
    .filter(l => viewMode === 'booked' || l.simpleStatus === 'Locked');
}

/**
 * Loads checked by Exception Center. Same date range and team/owner/equipment/search filters
 * as the rest of the page, but always the Booked population: the Booked/Locked toggle is a
 * financial-reporting choice, and Locked only keeps loads whose financials are final — which
 * by definition drops uncovered loads (no carrier yet), the ones the alerts exist to catch.
 */
export function selectExceptionLoads(raw: Load[], f: Filters): ComputedLoad[] {
  return selectLoads(raw, f, f.dateRange, 'booked');
}

/** One formula everywhere: revenue = all booked revenue; profit/margin/averages only from loads with revenue AND cost. */
export interface Agg {
  loads: number; finLoads: number; revenue: number; finRevenue: number;
  cost: number; profit: number; margin: number; avgRevenue: number; avgCost: number;
  /** Loads with revenue but no carrier cost yet (uncovered / cost pending): in revenue, not in profit or margin. */
  pendingLoads: number; pendingRevenue: number;
}
export function aggregate(ls: Load[]): Agg {
  let revenue = 0, finRevenue = 0, cost = 0, finLoads = 0, pendingLoads = 0, pendingRevenue = 0;
  for (const l of ls) {
    revenue += l.revenue ?? 0;
    if (hasFinancials(l)) { finLoads++; finRevenue += finRev(l); cost += finCost(l); }
    else if (l.revenue) { pendingLoads++; pendingRevenue += l.revenue; }
  }
  const profit = finRevenue - cost;
  return {
    loads: ls.length, finLoads, revenue, finRevenue, cost, profit, pendingLoads, pendingRevenue,
    margin: finRevenue > 0 ? (profit / finRevenue) * 100 : 0,
    avgRevenue: finLoads ? finRevenue / finLoads : 0,
    avgCost: finLoads ? cost / finLoads : 0,
  };
}

export function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) { const k = key(it); const arr = m.get(k); if (arr) arr.push(it); else m.set(k, [it]); }
  return m;
}

/** API loads win over CSV-imported loads with the same ID (RPT-01). */
export function dedupeLoads(ls: Load[]): Load[] {
  const byId = new Map<string, Load>();
  for (const l of ls) {
    const prev = byId.get(l.loadId);
    if (!prev || (prev.serviceSource === 'csv' && l.serviceSource !== 'csv')) byId.set(l.loadId, l);
  }
  return [...byId.values()];
}
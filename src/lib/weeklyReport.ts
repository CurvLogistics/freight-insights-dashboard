/**
 * Daniel's weekly executive scorecard (emailed every Monday by api/cron/weekly-insights.ts).
 * Every number uses the same rules as the dashboard: booked view, canceled/draft loads out,
 * ship date = scheduled pickup, profit/margin/averages only from loads with revenue AND cost.
 * The wording is fixed rules (no AI), so each sentence can be traced back to a number here.
 *
 * Relative .js imports only (no @/): the API imports this file.
 */
import type { Load, ComputedLoad } from '@/types/loads';
import { computeLoad, isActiveLoad, hasFinancials, isRatePending, isUncovered } from './computeLoads.js';
import { aggregate, addDays, shipDate, splitByCustomer, groupBy, type Agg } from './filters.js';
import { summarizeOtd } from './delayReasons.js';

export interface Week { start: string; end: string }

/** Monday–Sunday week that ended before `today` (YYYY-MM-DD, business day). */
export function lastFullWeek(today: string): Week {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const thisMonday = addDays(today, -((dow + 6) % 7));
  const start = addDays(thisMonday, -7);
  return { start, end: addDays(start, 6) };
}
const shiftWeek = (w: Week, weeks: number): Week => ({ start: addDays(w.start, weeks * 7), end: addDays(w.end, weeks * 7) });

export interface Kpis extends Agg {
  gpPerLoad: number;
  uncovered: number;
  /** Loads left out of profit: no customer rate yet, or no carrier cost yet. */
  missingRate: number;
}
export interface TrendPoint { start: string; loads: number; revenue: number; profit: number; margin: number; avgBuy: number }
export interface CustomerRow { name: string; loads: number; prevLoads: number; revenue: number; profit: number; margin: number; finLoads: number; avgBuy: number; prevAvgBuy: number }
export interface LaneRow { lane: string; loads: number; prevLoads: number; avgBuy: number; prevAvgBuy: number; low: number; high: number }
export interface MixRow { name: string; loads: number; prevLoads: number }
export interface CarrierRow { name: string; loads: number; spend: number; avgBuy: number; onTimePct: number | null; scored: number; late: number }
export interface LateLoad { loadId: string; customer: string; carrier: string; lane: string; hoursLate: number | null; why?: string }
export interface Note { title: string; detail: string }

export interface WeeklyReport {
  week: Week;
  prior: Week;
  kpis: { cur: Kpis; prev: Kpis };
  trend: TrendPoint[];
  /** Current week vs the 4 weeks before it (%), null when there's nothing to compare. */
  volumeVs4wk: number | null;
  buyVs4wk: number | null;
  teams: { name: string; loads: number; prevLoads: number; revenue: number; profit: number; margin: number }[];
  customers: CustomerRow[];
  lanes: LaneRow[];
  origins: MixRow[];
  destinations: MixRow[];
  carriers: CarrierRow[];
  carrierCount: number;
  top5Share: { cur: number; prev: number };
  service: {
    pickupPct: number | null; pickupScored: number;
    deliveryPct: number | null; deliveryScored: number;
    prevDeliveryPct: number | null;
    carrierLate: number; customerLate: number; shipperLate: number; notScored: number;
    lateLoads: LateLoad[];
  };
  /** badDates = late by more than MAX_REAL_LATE_HOURS: a wrong date in Turvo, not a real delay. */
  dataQuality: { ratePending: number; uncovered: number; noCarrier: number; badDates: string[] };
  attention: Note[];
  positives: Note[];
}

/** Lanes need this many loads this week to be compared (one load is not a price). */
export const MIN_REPORT_LANE_LOADS = 3;
const TOP_CUSTOMERS = 10;
const TOP_LANES = 10;
const TOP_CARRIERS = 10;
/** Later than this is a typo in an appointment (e.g. the wrong year), not a late truck. */
export const MAX_REAL_LATE_HOURS = 14 * 24;

const change = (cur: number, prev: number): number | null => (prev ? ((cur - prev) / prev) * 100 : null);
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

function kpisOf(ls: Load[]): Kpis {
  const a = aggregate(ls);
  const uncovered = ls.filter(isUncovered).length;
  return { ...a, gpPerLoad: a.finLoads ? a.profit / a.finLoads : 0, uncovered, missingRate: uncovered + ls.filter(isRatePending).length };
}

function inWeek(ls: ComputedLoad[], w: Week) {
  return ls.filter(l => { const d = shipDate(l); return !!d && d >= w.start && d <= w.end; });
}

/** Spend per carrier, split-paid loads to every carrier on them. */
function carrierSpend(ls: Load[]): Map<string, { loads: Load[]; spend: number; finSpend: number; finLoads: number }> {
  const m = new Map<string, { loads: Load[]; spend: number; finSpend: number; finLoads: number }>();
  for (const l of ls) {
    const parts = (l.carriers ?? []).filter(c => c.name?.trim());
    const list = parts.length >= 2 ? parts.map(c => ({ name: c.name.trim(), cost: c.cost || 0 }))
      : l.carrierName?.trim() ? [{ name: l.carrierName.trim(), cost: l.carrierCost ?? 0 }] : [];
    for (const p of list) {
      const g = m.get(p.name) ?? { loads: [], spend: 0, finSpend: 0, finLoads: 0 };
      g.loads.push(l);
      g.spend += p.cost;
      if (hasFinancials(l)) { g.finSpend += p.cost; g.finLoads++; }
      m.set(p.name, g);
    }
  }
  return m;
}

function top5Share(ls: Load[]): number {
  const spends = [...carrierSpend(ls).values()].map(g => g.spend).sort((a, b) => b - a);
  const total = sum(spends);
  return total ? (sum(spends.slice(0, 5)) / total) * 100 : 0;
}

function mix(cur: ComputedLoad[], prev: ComputedLoad[], key: (l: ComputedLoad) => string): MixRow[] {
  const c = groupBy(cur, key), p = groupBy(prev, key);
  return [...c.entries()]
    .map(([name, ls]) => ({ name, loads: ls.length, prevLoads: p.get(name)?.length ?? 0 }))
    .sort((a, b) => b.loads - a.loads);
}

const stateOf = (s?: string) => (s ?? '').trim().toUpperCase() || 'Unknown';
const fmtPct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/**
 * Build the report for the Monday–Sunday week ending before `today`.
 * `rawLoads` are the synced Turvo loads (broker aliases already merged).
 */
export function buildWeeklyReport(rawLoads: Load[], today: string): WeeklyReport {
  const week = lastFullWeek(today);
  const prior = shiftWeek(week, -1);
  const all = rawLoads.filter(isActiveLoad).map(computeLoad);
  const cur = inWeek(all, week);
  const prev = inWeek(all, prior);

  const kCur = kpisOf(cur), kPrev = kpisOf(prev);

  // Five-week trend, oldest first; the four weeks before the current one are the baseline.
  const trend: TrendPoint[] = [-4, -3, -2, -1, 0].map(n => {
    const w = shiftWeek(week, n);
    const a = aggregate(inWeek(all, w));
    return { start: w.start, loads: a.loads, revenue: a.revenue, profit: a.profit, margin: a.margin, avgBuy: a.avgCost };
  });
  const base = trend.slice(0, 4);
  const baseLoads = sum(base.map(t => t.loads)) / 4;
  const baseFin = all.filter(l => { const d = shipDate(l); return d >= shiftWeek(week, -4).start && d <= prior.end; });
  const baseAgg = aggregate(baseFin); // weighted by loads, not an average of weekly averages
  const volumeVs4wk = baseLoads ? change(kCur.loads, baseLoads) : null;
  const buyVs4wk = baseAgg.finLoads && kCur.finLoads ? change(kCur.avgCost, baseAgg.avgCost) : null;

  // Teams
  const prevTeams = groupBy(prev, l => l.team?.trim() || 'Unassigned');
  const teams = [...groupBy(cur, l => l.team?.trim() || 'Unassigned').entries()]
    .map(([name, ls]) => { const a = aggregate(ls); return { name, loads: a.loads, prevLoads: prevTeams.get(name)?.length ?? 0, revenue: a.revenue, profit: a.profit, margin: a.margin }; })
    .sort((a, b) => b.loads - a.loads);

  // Customers (split-billed loads count for every customer on them, like the dashboard)
  const prevCust = splitByCustomer(prev);
  const customers: CustomerRow[] = [...splitByCustomer(cur).entries()]
    .map(([name, ls]) => {
      const a = aggregate(ls), p = aggregate(prevCust.get(name) ?? []);
      return { name, loads: a.loads, prevLoads: p.loads, revenue: a.revenue, profit: a.profit, margin: a.margin, finLoads: a.finLoads, avgBuy: a.avgCost, prevAvgBuy: p.avgCost };
    })
    .sort((a, b) => b.loads - a.loads || b.revenue - a.revenue)
    .slice(0, TOP_CUSTOMERS);

  // Comparable lanes: state to state, only loads with a final cost, 3+ loads this week
  const finCur = cur.filter(l => hasFinancials(l) && l.stateLane !== 'Unknown');
  const prevLanes = groupBy(prev.filter(l => hasFinancials(l) && l.stateLane !== 'Unknown'), l => l.stateLane);
  const lanes: LaneRow[] = [...groupBy(finCur, l => l.stateLane).entries()]
    .filter(([, ls]) => ls.length >= MIN_REPORT_LANE_LOADS)
    .map(([lane, ls]) => {
      const costs = ls.map(l => l.carrierCost!);
      const p = prevLanes.get(lane) ?? [];
      return {
        lane, loads: ls.length, prevLoads: p.length,
        avgBuy: sum(costs) / costs.length, prevAvgBuy: p.length ? sum(p.map(l => l.carrierCost!)) / p.length : 0,
        low: Math.min(...costs), high: Math.max(...costs),
      };
    })
    .sort((a, b) => b.loads - a.loads)
    .slice(0, TOP_LANES);

  const origins = mix(cur, prev, l => stateOf(l.originState));
  const destinations = mix(cur, prev, l => stateOf(l.destinationState));

  // Carriers
  const spendMap = carrierSpend(cur);
  const carriers: CarrierRow[] = [...spendMap.entries()]
    .map(([name, g]) => {
      const otd = summarizeOtd(g.loads as ComputedLoad[]);
      return { name, loads: g.loads.length, spend: g.spend, avgBuy: g.finLoads ? g.finSpend / g.finLoads : 0, onTimePct: otd.truePct, scored: otd.trueScored, late: otd.carrierLate };
    })
    .sort((a, b) => b.spend - a.spend)
    .slice(0, TOP_CARRIERS);

  // Service (same "fair" on-time as the Service page)
  const otd = summarizeOtd(cur), otdPrev = summarizeOtd(prev);
  const puScored = cur.filter(l => l.onTimePickup === 'On Time' || l.onTimePickup === 'Late');
  const badDates = cur.filter(l => (l.minutesLate ?? 0) / 60 > MAX_REAL_LATE_HOURS).map(l => l.loadId);
  const lateLoads: LateLoad[] = cur
    .filter(l => l.onTimeDelivery === 'Late' && !badDates.includes(l.loadId))
    .sort((a, b) => (b.minutesLate ?? 0) - (a.minutesLate ?? 0))
    .slice(0, 8)
    .map(l => ({
      loadId: l.loadId, customer: l.customerName?.trim() || 'Unknown', carrier: l.carrierName?.trim() || '—', lane: l.lane,
      hoursLate: l.minutesLate != null ? l.minutesLate / 60 : null, why: l.delayFaultWhy,
    }));
  const service = {
    pickupPct: puScored.length ? (puScored.filter(l => l.onTimePickup === 'On Time').length / puScored.length) * 100 : null,
    pickupScored: puScored.length,
    deliveryPct: otd.truePct, deliveryScored: otd.trueScored, prevDeliveryPct: otdPrev.truePct,
    carrierLate: otd.carrierLate, customerLate: otd.excludedCustomer, shipperLate: otd.excludedShipper,
    notScored: cur.length - otd.trueScored - otd.excludedCustomer - otd.excludedShipper,
    lateLoads,
  };

  const dataQuality = {
    ratePending: cur.filter(isRatePending).length,
    uncovered: cur.filter(isUncovered).length,
    noCarrier: cur.filter(l => !l.carrierName?.trim()).length,
    badDates,
  };

  const share = { cur: top5Share(cur), prev: top5Share(prev) };
  const report: WeeklyReport = {
    week, prior, kpis: { cur: kCur, prev: kPrev }, trend, volumeVs4wk, buyVs4wk, teams, customers, lanes,
    origins, destinations, carriers, carrierCount: spendMap.size, top5Share: share, service, dataQuality,
    attention: [], positives: [],
  };
  const { attention, positives } = writeNotes(report);
  report.attention = attention;
  report.positives = positives;
  return report;
}

/** Fixed rules that turn the numbers into "Needs attention" and "Positive momentum" lines. */
export function writeNotes(r: WeeklyReport): { attention: Note[]; positives: Note[] } {
  const attention: Note[] = [], positives: Note[] = [];
  const { cur, prev } = r.kpis;

  // Volume and profit
  const vol = change(cur.loads, prev.loads);
  if (vol != null && vol >= 10) positives.push({ title: 'Volume up', detail: `${cur.loads} shipments, ${fmtPct(vol)} vs the prior week (${prev.loads}).` });
  if (vol != null && vol <= -10) attention.push({ title: 'Volume down', detail: `${cur.loads} shipments, ${fmtPct(vol)} vs the prior week (${prev.loads}).` });

  const gp = change(cur.profit, prev.profit);
  if (gp != null && gp >= 10) positives.push({ title: 'Gross profit up', detail: `${usd(cur.profit)}, ${fmtPct(gp)} vs ${usd(prev.profit)}.` });
  if (gp != null && gp <= -10) attention.push({ title: 'Gross profit down', detail: `${usd(cur.profit)}, ${fmtPct(gp)} vs ${usd(prev.profit)}.` });

  const marginPts = cur.margin - prev.margin;
  if (prev.finLoads && Math.abs(marginPts) >= 0.5) {
    (marginPts > 0 ? positives : attention).push({
      title: marginPts > 0 ? 'Margin improved' : 'Margin slipped',
      detail: `${cur.margin.toFixed(2)}% vs ${prev.margin.toFixed(2)}% (${marginPts > 0 ? '+' : ''}${marginPts.toFixed(2)} pts).`,
    });
  }
  // Profit up only because of volume
  const gpl = change(cur.gpPerLoad, prev.gpPerLoad);
  if (gp != null && gp > 0 && gpl != null && gpl <= -3) {
    attention.push({ title: 'GP per shipment down', detail: `Total GP rose, but GP per shipment fell ${fmtPct(gpl)} (${usd(cur.gpPerLoad)} vs ${usd(prev.gpPerLoad)}): the gain came from volume, not margin.` });
  }

  // Buying
  const buy = change(cur.avgCost, prev.avgCost);
  if (buy != null && cur.finLoads && prev.finLoads) {
    if (buy <= -3) positives.push({ title: 'Average truck buy down', detail: `${usd(cur.avgCost)} vs ${usd(prev.avgCost)} (${fmtPct(buy)}).` });
    if (buy >= 3) attention.push({ title: 'Average truck buy up', detail: `${usd(cur.avgCost)} vs ${usd(prev.avgCost)} (${fmtPct(buy)}).` });
  }
  const compared = r.lanes.filter(l => l.prevLoads > 0 && l.prevAvgBuy > 0);
  const cheaper = compared.filter(l => l.avgBuy < l.prevAvgBuy);
  const dearer = compared.filter(l => l.avgBuy > l.prevAvgBuy * 1.05);
  if (compared.length >= 2 && cheaper.length === compared.length) {
    positives.push({ title: 'Lower buy rates on every compared lane', detail: `${cheaper.map(l => l.lane).join(', ')}.` });
  } else if (cheaper.length >= 2) {
    positives.push({ title: `Lower buy rates on ${cheaper.length} of ${compared.length} compared lanes`, detail: `${cheaper.map(l => l.lane).join(', ')}.` });
  }
  for (const l of dearer) {
    attention.push({ title: `${l.lane} buy rate up`, detail: `${usd(l.avgBuy)} avg on ${l.loads} loads vs ${usd(l.prevAvgBuy)} the prior week (${fmtPct(change(l.avgBuy, l.prevAvgBuy)!)}).` });
  }

  // Customers
  for (const c of r.customers) {
    if (c.finLoads >= 3 && c.margin < 5) attention.push({ title: `${c.name}: low margin`, detail: `${c.margin.toFixed(1)}% on ${c.loads} loads (${usd(c.profit)} GP).` });
    if (c.prevLoads >= 3 && c.loads <= c.prevLoads * 0.6) attention.push({ title: `${c.name}: volume down`, detail: `${c.loads} loads vs ${c.prevLoads} the prior week.` });
    if (c.prevLoads >= 2 && c.loads >= c.prevLoads * 1.5 && c.loads - c.prevLoads >= 3) positives.push({ title: `${c.name}: volume up`, detail: `${c.loads} loads vs ${c.prevLoads} the prior week.` });
  }

  // Service
  const s = r.service;
  if (s.deliveryPct != null && s.deliveryScored >= 5) {
    if (s.deliveryPct < 85) attention.push({ title: 'On-time delivery below 85%', detail: `${s.deliveryPct.toFixed(1)}% on ${s.deliveryScored} scored loads; ${s.carrierLate} late on the carrier.` });
    else if (s.prevDeliveryPct != null && s.deliveryPct - s.prevDeliveryPct >= 3) positives.push({ title: 'On-time delivery improved', detail: `${s.deliveryPct.toFixed(1)}% vs ${s.prevDeliveryPct.toFixed(1)}% the prior week.` });
  }
  for (const c of r.carriers) {
    if (c.scored >= 2 && c.late >= 2) attention.push({ title: `${c.name}: ${c.late} late deliveries`, detail: `${c.late} of ${c.scored} scored loads late (${usd(c.spend)} spend this week).` });
  }

  // Concentration
  if (r.top5Share.prev && r.top5Share.cur - r.top5Share.prev >= 10) attention.push({ title: 'Carrier spend more concentrated', detail: `Top 5 carriers: ${r.top5Share.cur.toFixed(1)}% of spend vs ${r.top5Share.prev.toFixed(1)}%.` });
  if (r.top5Share.prev && r.top5Share.prev - r.top5Share.cur >= 10) positives.push({ title: 'Carrier spend more diversified', detail: `Top 5 carriers: ${r.top5Share.cur.toFixed(1)}% of spend vs ${r.top5Share.prev.toFixed(1)}%.` });

  // Data
  const dq = r.dataQuality;
  if (dq.badDates.length) {
    attention.push({ title: 'Dates to fix in Turvo', detail: `${dq.badDates.join(', ')}: delivered more than ${MAX_REAL_LATE_HOURS / 24} days after the appointment, most likely a wrong date (e.g. the year). They count as late until fixed.` });
  }
  if (dq.ratePending || dq.uncovered) {
    attention.push({ title: 'Rates still missing in Turvo', detail: `${dq.ratePending} ${dq.ratePending === 1 ? 'load' : 'loads'} waiting for the customer rate, ${dq.uncovered} without a carrier cost: they are left out of profit and margin until entered.` });
  }

  return { attention, positives };
}

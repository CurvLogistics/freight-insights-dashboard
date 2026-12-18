import type { ComputedLoad } from '@/types/loads';
import { laneOf, UNKNOWN_LANE, hasFinancials, finRev, finCost } from '@/lib/computeLoads';
import { ownerOf, shipDate } from '@/lib/filters';
import { cityLaneOf } from '@/lib/regions';

export interface NameCount { name: string; loads: number }

export interface TopLane {
  lane: string;
  loads: number;
  /** Share of the selection's loads on this lane (0–100). */
  sharePct: number;
  revenue: number;
  profit: number;
  /** Margin % over loads that have both revenue and carrier cost; null if none do. */
  margin: number | null;
  /** Average revenue per load with financials; null if none. */
  avgRate: number | null;
  /** Average carrier cost per load with financials; null if none. */
  avgCost: number | null;
  /** Most recent ship date on this lane; null if none. */
  lastRun: string | null;
  /** Who runs this lane, most loads first — so agents can see each other's strong lanes. */
  agents: NameCount[];
  /** Customers shipping on this lane, most loads first. */
  customers: NameCount[];
}

const ranked = (m: Map<string, number>): NameCount[] =>
  [...m].map(([name, loads]) => ({ name, loads })).sort((a, b) => b.loads - a.loads || a.name.localeCompare(b.name));

/**
 * Lanes with the most loads in the given (already filtered) loads — e.g. the selected person
 * or group for the selected dates. Loads with no origin/destination are left out.
 */
export function topLanesByVolume(loads: ComputedLoad[], limit = 15): TopLane[] {
  const byLane = new Map<string, { loads: number; finLoads: number; revenue: number; cost: number; lastRun: string; agents: Map<string, number>; customers: Map<string, number> }>();
  let total = 0;
  for (const l of loads) {
    if (laneOf(l) === UNKNOWN_LANE) continue;
    // Same lane names as Lane Performance on the same page (Nogales = Rio Rico)
    const lane = cityLaneOf(l, laneOf(l));
    total++;
    let e = byLane.get(lane);
    if (!e) byLane.set(lane, (e = { loads: 0, finLoads: 0, revenue: 0, cost: 0, lastRun: '', agents: new Map(), customers: new Map() }));
    e.loads++;
    const d = shipDate(l);
    if (d && d > e.lastRun) e.lastRun = d;
    if (hasFinancials(l)) { e.finLoads++; e.revenue += finRev(l); e.cost += finCost(l); }
    const agent = ownerOf(l);
    e.agents.set(agent, (e.agents.get(agent) ?? 0) + 1);
    const customer = l.customerName?.trim() || 'Unknown';
    e.customers.set(customer, (e.customers.get(customer) ?? 0) + 1);
  }
  return [...byLane]
    .map(([lane, e]) => ({
      lane,
      loads: e.loads,
      sharePct: total ? (e.loads / total) * 100 : 0,
      revenue: e.revenue,
      profit: e.revenue - e.cost,
      margin: e.revenue > 0 ? ((e.revenue - e.cost) / e.revenue) * 100 : null,
      avgRate: e.finLoads ? e.revenue / e.finLoads : null,
      avgCost: e.finLoads ? e.cost / e.finLoads : null,
      lastRun: e.lastRun || null,
      agents: ranked(e.agents),
      customers: ranked(e.customers),
    }))
    .sort((a, b) => b.loads - a.loads || b.revenue - a.revenue || a.lane.localeCompare(b.lane))
    .slice(0, limit);
}

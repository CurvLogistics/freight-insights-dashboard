/**
 * Company lane rates, anonymized: carrier cost per lane across every broker's loads, for a Broker who
 * only receives their own loads (api/lane-rates.ts). Only counts and rounded cost statistics leave
 * the server: never revenue, profit, margin, customer / carrier / broker names or load IDs.
 *
 * No '@/' imports: this file is also imported by the Vercel API.
 */
import { toBusinessDate } from './dates.js';

/** Fewest loads that are NOT the viewer's before a lane is shown (stops subtracting their own loads to get someone else's rate). */
export const MIN_LANE_LOADS = 3;
/** Fewest loads before a typical range (25th–75th percentile) is shown. */
export const RANGE_MIN_LOADS = 5;
/** Every dollar figure is rounded to this. */
export const ROUND_TO = 25;

export interface MarketLoadInput {
  originCity?: string;
  originState?: string;
  destinationCity?: string;
  destinationState?: string;
  equipmentType?: string;
  carrierName?: string;
  carrierCost?: number;
  shipmentStatus?: string;
  scheduledPickupDate?: string;
  pickupDate?: string;
  deliveryDate?: string;
}

export interface LaneMarketRow {
  level: 'city' | 'state';
  origin: string;        // "Laredo, TX" or "TX"
  destination: string;
  equipment: string;
  loads: number;
  avgCost: number;
  medianCost: number;
  typicalLow: number | null;   // 25th percentile, only with 5+ loads
  typicalHigh: number | null;  // 75th percentile, only with 5+ loads
}

export interface LaneMarketResult {
  start: string;
  end: string;
  lanes: LaneMarketRow[];
}

const INACTIVE_STATUS = /^\s*(cancell?ed|draft)\b/i;
const round = (n: number) => Math.round(n / ROUND_TO) * ROUND_TO;
const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
const clean = (s?: string) => (s ?? '').trim();

/** Linear-interpolated percentile of sorted values (p in 0–1). */
function percentile(sorted: number[], p: number): number {
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/**
 * Carrier cost per lane (city → city and state → state, per equipment) for loads shipping in
 * [start, end]. Only covered, active loads with a carrier cost count. `isMine` marks the viewer's
 * own loads: a lane needs MIN_LANE_LOADS loads that aren't theirs to be shown.
 */
export function buildLaneMarket(
  loads: MarketLoadInput[],
  start: string,
  end: string,
  isMine: (l: MarketLoadInput) => boolean,
): LaneMarketResult {
  const groups = new Map<string, { row: Omit<LaneMarketRow, 'loads' | 'avgCost' | 'medianCost' | 'typicalLow' | 'typicalHigh'>; costs: number[]; others: number }>();

  for (const l of loads) {
    if (INACTIVE_STATUS.test(l.shipmentStatus || '')) continue;
    if (!clean(l.carrierName) || !l.carrierCost || l.carrierCost <= 0) continue;
    const d = toBusinessDate(l.scheduledPickupDate || l.pickupDate || l.deliveryDate);
    if (!d || d < start || d > end) continue;

    const oState = clean(l.originState).toUpperCase();
    const dState = clean(l.destinationState).toUpperCase();
    if (!oState || !dState) continue;
    const oCity = clean(l.originCity);
    const dCity = clean(l.destinationCity);
    const equipment = clean(l.equipmentType) || 'Unknown';
    const mine = isMine(l);

    const keys: [LaneMarketRow['level'], string, string][] = [['state', oState, dState]];
    if (oCity && dCity) keys.push(['city', `${titleCase(oCity)}, ${oState}`, `${titleCase(dCity)}, ${dState}`]);
    for (const [level, origin, destination] of keys) {
      const key = `${level}|${origin.toLowerCase()}|${destination.toLowerCase()}|${equipment.toLowerCase()}`;
      const g = groups.get(key) ?? { row: { level, origin, destination, equipment }, costs: [], others: 0 };
      g.costs.push(l.carrierCost);
      if (!mine) g.others++;
      groups.set(key, g);
    }
  }

  const lanes: LaneMarketRow[] = [];
  for (const g of groups.values()) {
    if (g.others < MIN_LANE_LOADS) continue;
    const sorted = [...g.costs].sort((a, b) => a - b);
    const n = sorted.length;
    const withRange = n >= RANGE_MIN_LOADS;
    lanes.push({
      ...g.row,
      loads: n,
      avgCost: round(sorted.reduce((s, c) => s + c, 0) / n),
      medianCost: round(percentile(sorted, 0.5)),
      typicalLow: withRange ? round(percentile(sorted, 0.25)) : null,
      typicalHigh: withRange ? round(percentile(sorted, 0.75)) : null,
    });
  }
  lanes.sort((a, b) => b.loads - a.loads || a.origin.localeCompare(b.origin));
  return { start, end, lanes };
}

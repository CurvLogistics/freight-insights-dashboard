import { describe, it, expect } from 'vitest';
import { computeLoad } from '@/lib/computeLoads';
import { cashItems, weeklyForecast } from '@/lib/cashflow';
import type { Load } from '@/types/loads';
import { isActiveLoad, isMissingPickup } from '@/lib/computeLoads';
import { buildLaneVolatility } from '@/lib/laneVolatility';
import { brokerDrilldown } from '@/lib/brokerDrilldown';
import { summarizeCarriers, mostRecentCarrier } from '@/lib/laneCarriers';
import { parseDelayReason, summarizeOtd } from '@/lib/delayReasons';
import { matchesFilters, selectExceptionLoads, type Filters } from '@/lib/filters';
import { scoredOf, lowCoverage } from '@/lib/scoredCounts';
import { toBusinessDate } from '@/lib/dates';
import { selectLoads, shipDate, matchesFocus, minRankLoads, ownerOf, aggregate, groupBy, businessToday, businessTodayDate, addDays, customerShares, splitByCustomer, applyFocus } from '@/lib/filters';
import { laneOf } from '@/lib/computeLoads';
import { laneCompareRanges } from '@/lib/laneComparison';
import { normalizeCityNames } from '@/lib/cityNames';
import { worstCarrierOn } from '@/components/BusinessIntelligence';
import { deliveryStatus } from '@/lib/delayReasons';
import { brokerPeriodComparison } from '@/lib/brokerPeriodComparison';
import { dwellHours, hoursAtShipperOf, hoursAtReceiverOf, longWaitAtReceiver } from '@/lib/dwell';

const rescheduled = (extra: Partial<Load>): Load => ({
  loadId: 'T-1', serviceSource: 'turvo', shipmentStatus: 'Delivered',
  onTimeDelivery: 'Late', deliveryRescheduled: true, appointmentShiftHours: 24, ...extra,
});

const baseFilters: Filters = { dateRange: { start: '2026-10-01', end: '2026-10-07' }, excludedTeams: [], owners: [], equipmentType: 'all', search: '' };
const mk = (id: string, extra: Partial<Load> = {}): Load => ({
  loadId: id, shipmentStatus: 'Delivered', pickupDate: '2026-10-03', revenue: 1000, carrierCost: 800,
  originCity: 'Hutchins', originState: 'TX', destinationCity: 'Bronx', destinationState: 'NY', ...extra,
});

describe('reschedules and on-time %', () => {
  it('excludes customer reschedules', () => {
    const l = computeLoad(rescheduled({ rescheduleReason: 'customer' }));
    expect(l.onTimeDelivery).toBe('Excluded');
    expect(l.onTimeDeliveryRaw).toBe('Late');
    expect(l.excludedFromOnTime).toBe(true);
  });

  it('never excuses a load that was late against its revised appointment (QA: CL-27161)', () => {
    const l = computeLoad(rescheduled({ rescheduleReason: 'customer', onTimeDeliveryTurvo: 'Late', onTimeDeliveryOriginal: 'Late' }));
    expect(l.excludedFromOnTime).toBe(false);
    expect(l.onTimeDelivery).toBe('Late');
    expect(l.delayFault).toBe('carrier');
  });

  it('scores a move with an unknown reason and flags it for review', () => {
    const l = computeLoad(rescheduled({ rescheduleReason: 'unknown', onTimeDeliveryTurvo: 'On Time', onTimeDeliveryOriginal: 'Late' }));
    expect(l.excludedFromOnTime).toBe(false);
    expect(l.onTimeDelivery).toBe('Late');
    expect(l.delayFault).toBe('unknown');
    expect(summarizeOtd([l]).excludedCustomer).toBe(0);
  });

  it('still scores carrier reschedules', () => {
    const l = computeLoad(rescheduled({ rescheduleReason: 'carrier' }));
    expect(l.onTimeDelivery).toBe('Late');
    expect(l.excludedFromOnTime).toBe(false);
  });
});

describe('weeklyForecast', () => {
  it('puts a due date in the right week and past dates in overdue', () => {
    const asOf = '2026-10-14'; // Wednesday, so week 1 starts Monday 10/12
    const loads: Load[] = [
      { loadId: 'A', shipmentStatus: 'Delivered', arInvoiceAmount: 1000, arOpenBalance: 1000, arPaid: false, arDueDate: '2026-10-22' },
      { loadId: 'B', shipmentStatus: 'Delivered', arInvoiceAmount: 500, arOpenBalance: 500, arPaid: false, arDueDate: '2026-10-01' },
    ];
    const fc = weeklyForecast(cashItems(loads, 'ar', asOf), [], 4, asOf);
    expect(fc.buckets[0].weekStart).toBe('2026-10-12');
    expect(fc.buckets[1].ar).toBe(1000);
    expect(fc.overdueAr).toBe(500);
  });
});

describe('isActiveLoad (Business Health load count)', () => {
  it('excludes canceled loads regardless of spelling/casing', () => {
    for (const s of ['Canceled', 'Cancelled', 'CANCELED', ' canceled ', 'Canceled - customer', 'Draft', 'draft']) {
      expect(isActiveLoad({ shipmentStatus: s })).toBe(false);
    }
  });
  it('keeps live loads', () => {
    for (const s of ['Completed', 'Processing', 'Tendered', 'En route', undefined]) {
      expect(isActiveLoad({ shipmentStatus: s })).toBe(true);
    }
  });
});

describe('Lane Volatility', () => {
  const lane = { originCity: 'Miami', originState: 'FL', destinationCity: 'Atlanta', destinationState: 'GA' };
  const loads: Load[] = [
    { loadId: '1', broker: 'Ana', revenue: 1000, carrierCost: 900, ...lane },
    { loadId: '2', broker: 'Ana', revenue: 2000, carrierCost: 1700, ...lane },
    { loadId: '3', broker: 'Ben', revenue: 5000, carrierCost: 1000, ...lane },
  ];
  const ownerFilter = (owner: string): Filters =>
    ({ dateRange: { start: '', end: '' }, excludedTeams: [], owners: [owner], equipmentType: 'all', search: '' });

  it('averages the lane for the selected owner (global owner filter)', () => {
    const rows = buildLaneVolatility(loads.filter(l => matchesFilters(l, ownerFilter('Ana'))));
    expect(rows).toHaveLength(1);
    expect(rows[0].loads).toBe(2);
    expect(rows[0].avgRevenue).toBe(1500);
    expect(rows[0].avgCost).toBe(1300);
  });
  it('returns nothing for an owner with no loads', () => {
    expect(buildLaneVolatility(loads.filter(l => matchesFilters(l, ownerFilter('Zoe'))))).toEqual([]);
  });
});

describe('Missing Pickup', () => {
  const now = '2026-10-14T12:00:00Z';
  const base: Load = { loadId: 'P', serviceSource: 'turvo', pickupDate: '2026-10-13', scheduledPickupDate: '2026-10-13T12:00:00Z' };
  it('flags a past pickup with no arrival', () => {
    expect(isMissingPickup(base, now)).toBe(true);
  });
  it('ignores pickups that have an arrival', () => {
    expect(isMissingPickup({ ...base, pickupArrival: '2026-10-13T13:00:00Z' }, now)).toBe(false);
  });
  it('ignores future pickups', () => {
    expect(isMissingPickup({ ...base, scheduledPickupDate: '2026-10-15T12:00:00Z' }, now)).toBe(false);
  });
});

describe('Productivity drill-down', () => {
  const mk = (id: string, broker: string, lane: string, customerName: string, revenue: number, carrierCost: number) =>
    computeLoad({ loadId: id, broker, customerName, revenue, carrierCost,
      originCity: lane, originState: 'FL', destinationCity: 'Atlanta', destinationState: 'GA' });
  const loads = [
    mk('1', 'Ana', 'Miami', 'Acme', 1000, 900),
    mk('2', 'Ana', 'Miami', 'Acme', 1200, 1000),
    mk('3', 'Ana', 'Tampa', 'Beta', 2000, 1500),
    mk('4', 'Ben', 'Miami', 'Acme', 5000, 1000),
  ];
  it('ranks the operator\'s own lanes and customers by volume', () => {
    const d = brokerDrilldown(loads, 'Ana');
    expect(d.loads).toHaveLength(3);
    // Lanes are only listed with more than 5 loads; smaller ones still show under their state
    expect(d.lanes).toHaveLength(0);
    expect(d.states).toHaveLength(1);
    expect(d.states[0]).toMatchObject({ name: 'GA', loads: 3, revenue: 4200, profit: 800 });
    expect(d.states[0].lanes[0]).toMatchObject({ name: 'Miami, FL → Atlanta, GA', loads: 2, revenue: 2200, profit: 300 });
    expect(d.customers.map(c => [c.name, c.loads])).toEqual([['Acme', 2], ['Beta', 1]]);
  });

  it('lists every lane with more than 5 loads, with no top-10 cap', () => {
    const many = Array.from({ length: 12 }, (_, lane) =>
      Array.from({ length: 6 }, (_, i) => mk(`${lane}-${i}`, 'Ana', `City${lane}`, 'Acme', 1000, 800))).flat();
    const small = mk('s1', 'Ana', 'Tiny', 'Acme', 1000, 800);
    const d = brokerDrilldown([...many, small], 'Ana');
    expect(d.lanes).toHaveLength(12);
    expect(d.states[0].lanes).toHaveLength(13);
  });
});


describe('Lane Intelligence carrier table', () => {
  const ship = (carrier: string, date: string, cost: number | null) =>
    ({ carrier, date, cost: cost ?? 0, hasCost: cost != null });
  const shipments = [
    ship('Alpha', '2026-10-10', 1000),
    ship('Beta', '2026-09-01', 900), ship('Beta', '2026-09-05', 1100), ship('Beta', '2026-09-20', 1300),
    ship('Gamma', '2026-08-01', null),
  ];
  it('defaults to highest volume first', () => {
    expect(summarizeCarriers(shipments).map(c => c.carrier)).toEqual(['Beta', 'Alpha', 'Gamma']);
  });
  it('sorts by last run and cost both ways, missing cost last', () => {
    expect(summarizeCarriers(shipments, 'lastDate', 'desc').map(c => c.carrier)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(summarizeCarriers(shipments, 'lastDate', 'asc').map(c => c.carrier)).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect(summarizeCarriers(shipments, 'lastCost', 'asc').map(c => c.carrier)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(summarizeCarriers(shipments, 'avgCost', 'desc').map(c => c.carrier)).toEqual(['Beta', 'Alpha', 'Gamma']);
    expect(summarizeCarriers(shipments, 'loads', 'asc').map(c => c.carrier)).toEqual(['Alpha', 'Gamma', 'Beta']);
  });
  it('still finds the most recent carrier for the summary line', () => {
    expect(mostRecentCarrier(summarizeCarriers(shipments))?.carrier).toBe('Alpha');
  });
});

describe('Delay reasons (tickets 13–14)', () => {
  it('parses the agreed comment format and codes', () => {
    expect(parseDelayReason('RDD / delivery appointment / product availability')).toBe('shipper');
    expect(parseDelayReason('Customer moved delivery appointment')).toBe('customer');
    expect(parseDelayReason('Truck breakdown on I-95')).toBe('carrier');
    expect(parseDelayReason('CARRIER')).toBe('carrier');
    expect(parseDelayReason('')).toBeNull();
    expect(parseDelayReason('see notes')).toBeNull();
  });

  const late = (extra: Partial<Load>): Load => ({
    loadId: 'D', serviceSource: 'turvo', onTimeDelivery: 'Late', onTimeDeliveryOriginal: 'Late', ...extra,
  });

  it('Turvo reason wins: shipper fault is excused, carrier fault is scored', () => {
    const shipper = computeLoad(late({ delayReason: 'Product not ready' }));
    expect(shipper.delayFault).toBe('shipper');
    expect(shipper.delayFaultSource).toBe('turvo');
    expect(shipper.onTimeDelivery).toBe('Excluded');

    const carrier = computeLoad(late({ delayReason: 'Driver breakdown', deliveryRescheduled: true, rescheduleReason: 'customer' }));
    expect(carrier.delayFault).toBe('carrier');
    expect(carrier.onTimeDelivery).toBe('Late');
  });

  it('a late load with no reason is the carrier\'s', () => {
    const l = computeLoad(late({}));
    expect(l.delayFault).toBe('carrier');
    expect(l.delayFaultSource).toBe('inferred');
  });

  it('shows raw and true on-time side by side', () => {
    const loads = [
      computeLoad({ loadId: '1', serviceSource: 'turvo', onTimeDelivery: 'On Time', onTimeDeliveryOriginal: 'On Time' }),
      computeLoad(late({ loadId: '2' })),
      computeLoad(late({ loadId: '3', delayReason: 'Customer RDD change' })),
      computeLoad(late({ loadId: '4', deliveryRescheduled: true, rescheduleReason: 'shipper_delay', appointmentShiftHours: 24 })),
    ];
    const s = summarizeOtd(loads);
    expect(s.rawPct).toBe(25);        // 1 of 4 on time vs. original appointment
    expect(s.truePct).toBe(50);       // 1 of 2 once customer + shipper delays are excused
    expect(s.excludedCustomer).toBe(1);
    expect(s.excludedShipper).toBe(1);
    expect(s.carrierLate).toBe(1);
  });
});

describe('QA: dates use the US business day', () => {
  it('moves a UTC timestamp after midnight back to the US evening', () => {
    expect(toBusinessDate('2026-10-08T02:30:00Z')).toBe('2026-10-07');
    expect(toBusinessDate('2026-10-08T14:00:00Z')).toBe('2026-10-08');
  });
  it('keeps plain dates and local/offset timestamps as written', () => {
    expect(toBusinessDate('2026-10-08')).toBe('2026-10-08');
    expect(toBusinessDate('2026-10-07T22:00:00-05:00')).toBe('2026-10-07');
    expect(toBusinessDate('2026-10-07T22:00:00')).toBe('2026-10-07');
  });
  it('a pickup late on the last evening stays inside the range', () => {
    const l = mk('A', { pickupDate: '2026-10-08T01:00:00Z' }); // Oct 7, 9 PM ET
    expect(shipDate(l)).toBe('2026-10-07');
    expect(selectLoads([l], baseFilters, baseFilters.dateRange, 'booked')).toHaveLength(1);
  });
});

describe('QA: Booked vs Locked use the same date and exclude cancellations', () => {
  const loads = [
    mk('B1'), mk('B2', { shipmentStatus: 'Ready for Billing' }), mk('B3', { readyToBillDate: '2026-10-05' }),
    mk('C1', { shipmentStatus: 'Cancelled' }), mk('C2', { shipmentStatus: 'Canceled - customer' }),
  ];
  it('Booked = all active loads in range; Locked = the finalized subset', () => {
    expect(selectLoads(loads, baseFilters, baseFilters.dateRange, 'booked').map(l => l.loadId)).toEqual(['B1', 'B2', 'B3']);
    expect(selectLoads(loads, baseFilters, baseFilters.dateRange, 'locked').map(l => l.loadId)).toEqual(['B2', 'B3']);
  });
});

describe('QA: lanes differing only by capitalization are one lane', () => {
  it('normalizes case and spacing', () => {
    expect(laneOf(mk('X', { originCity: 'HUTCHINS ', originState: 'tx', destinationCity: 'bronx', destinationState: 'NY' })))
      .toBe(laneOf(mk('Y')));
    expect(laneOf(mk('Y'))).toBe('Hutchins, TX → Bronx, NY');
  });
});

describe('QA: row-click focus and broker totals reconcile', () => {
  const loads = selectLoads([
    mk('1', { customerName: 'Katzman', broker: 'Jaime Morales' }),
    mk('2', { customerName: 'Katzman ', broker: ' Jaime Morales' }),
    mk('3', { customerName: 'Other', broker: '' }),
  ], baseFilters, baseFilters.dateRange, 'booked');

  it('focus matches the same names the rank tables show (trimmed, Unassigned/Unknown)', () => {
    expect(loads.filter(l => matchesFocus(l, { type: 'customer', value: 'Katzman' }))).toHaveLength(2);
    expect(loads.filter(l => matchesFocus(l, { type: 'broker', value: 'Jaime Morales' }))).toHaveLength(2);
    expect(loads.filter(l => matchesFocus(l, { type: 'broker', value: 'Unassigned' }))).toHaveLength(1);
  });
  it('broker totals add up to the overall load count and revenue', () => {
    const byBroker = [...groupBy(loads, ownerOf).values()].map(aggregate);
    expect(byBroker.reduce((s, a) => s + a.loads, 0)).toBe(aggregate(loads).loads);
    expect(byBroker.reduce((s, a) => s + a.revenue, 0)).toBe(aggregate(loads).revenue);
  });
});

describe('QA: rank-table minimum scales with the range', () => {
  it('short ranges no longer require 10 loads', () => {
    expect(minRankLoads({ start: '2026-10-01', end: '2026-10-07' })).toBe(2);
    expect(minRankLoads({ start: '2026-10-01', end: '2026-10-14' })).toBe(5);
    expect(minRankLoads({ start: '2026-09-27', end: '2026-10-26' })).toBe(10);
  });
});

describe('QA: loads missing carrier cost stay out of profit and margin', () => {
  it('counts revenue but not margin for cost-pending loads', () => {
    const a = aggregate([mk('F1'), mk('F2', { carrierCost: undefined })]);
    expect(a.loads).toBe(2);
    expect(a.revenue).toBe(2000);
    expect(a.finLoads).toBe(1);
    expect(a.margin).toBeCloseTo(20);
  });
});

describe('QA: uncovered loads (no carrier, $0 payable) are cost-pending, not 100% margin', () => {
  it('keeps revenue but leaves the load out of profit and margin', () => {
    const a = aggregate([mk('F1'), mk('U1', { carrierName: '', carrierCost: 0 })]);
    expect(a.loads).toBe(2);
    expect(a.revenue).toBe(2000);
    expect(a.finLoads).toBe(1);
    expect(a.margin).toBeCloseTo(20);
  });
});

describe('Revenue vs profit: loads with no carrier cost yet are called out', () => {
  it('counts cost-pending loads so revenue - pendingRevenue = finRevenue', () => {
    const a = aggregate([mk('F1'), mk('F2', { carrierCost: undefined, revenue: 500 })]);
    expect(a.pendingLoads).toBe(1);
    expect(a.pendingRevenue).toBe(500);
    expect(a.revenue - a.pendingRevenue).toBe(a.finRevenue);
  });

  it('counts uncovered loads too, and is zero when every load has cost', () => {
    const a = aggregate([mk('F1'), mk('U1', { carrierName: '', carrierCost: 0, revenue: 1200 })]);
    expect(a.pendingLoads).toBe(1);
    expect(a.revenue - a.pendingRevenue).toBe(a.finRevenue);
    const full = aggregate([mk('F1'), mk('F2')]);
    expect(full.pendingLoads).toBe(0);
    expect(full.pendingRevenue).toBe(0);
  });
});

describe('QA: days-since uses the real business date, not a fixed demo date', () => {
  it('is never negative for a recent ship date', () => {
    const today = businessTodayDate();
    const last = new Date(addDays(businessToday(), -4) + 'T00:00:00Z');
    expect(Math.round((today.getTime() - last.getTime()) / 86400000)).toBe(4);
  });
});

describe('RPT-19: city spellings merged from the data, not a fixed list', () => {
  const ld = (id: string, dest: string, st = 'NY') => mk(id, { originCity: 'Rio Rico', originState: 'AZ', destinationCity: dest, destinationState: st });
  it('merges "The Bronx" into the more common "Bronx"', () => {
    const out = normalizeCityNames([ld('1', 'Bronx'), ld('2', 'Bronx'), ld('3', 'The Bronx')]);
    expect(new Set(out.map(laneOf))).toEqual(new Set(['Rio Rico, AZ → Bronx, NY']));
  });
  it('merges St. / Saint and ignores punctuation', () => {
    const out = normalizeCityNames([ld('1', 'St. Louis', 'MO'), ld('2', 'Saint Louis', 'MO'), ld('3', 'St Louis', 'MO')]);
    expect(new Set(out.map(l => l.destinationCity)).size).toBe(1);
  });
  it('leaves a "The" city alone when no other spelling exists, and never merges across states', () => {
    const out = normalizeCityNames([ld('1', 'The Dalles', 'OR'), ld('2', 'Bronx', 'NY'), ld('3', 'The Bronx', 'TX')]);
    expect(out.map(l => l.destinationCity)).toEqual(['The Dalles', 'Bronx', 'The Bronx']);
  });
});

describe('RPT-09: Lane Comparison uses Mon–Sun weeks', () => {
  // 2026-10-28 is a Wednesday.
  it('defaults to last full week vs the week before', () => {
    const r = laneCompareRanges('lastWeek', '2026-10-28');
    expect(r.a).toEqual({ start: '2026-10-19', end: '2026-10-25' });
    expect(r.b).toEqual({ start: '2026-10-12', end: '2026-10-18' });
  });
  it('this week so far = Monday to yesterday, vs the same weekdays last week', () => {
    const r = laneCompareRanges('thisWeek', '2026-10-28');
    expect(r.a).toEqual({ start: '2026-10-26', end: '2026-10-27' });
    expect(r.b).toEqual({ start: '2026-10-19', end: '2026-10-20' });
  });
  it('on a Monday, this week falls back to last full week', () => {
    expect(laneCompareRanges('thisWeek', '2026-10-26')).toEqual(laneCompareRanges('lastWeek', '2026-10-26'));
  });
  it('on a Sunday, last week is the week that ended a week ago', () => {
    expect(laneCompareRanges('lastWeek', '2026-11-01').a).toEqual({ start: '2026-10-19', end: '2026-10-25' });
  });
  it('last 30 days ends yesterday, vs the 30 days right before', () => {
    const r = laneCompareRanges('last30', '2026-10-28');
    expect(r.a).toEqual({ start: '2026-09-28', end: '2026-10-27' });
    expect(r.b).toEqual({ start: '2026-08-29', end: '2026-09-27' });
  });
  it('last 90 days ends yesterday, vs the 90 days right before', () => {
    const r = laneCompareRanges('last90', '2026-10-28');
    expect(r.a).toEqual({ start: '2026-07-30', end: '2026-10-27' });
    expect(r.b).toEqual({ start: '2026-05-01', end: '2026-07-29' });
  });
  it('last quarter is the last full calendar quarter, vs the one before', () => {
    const r = laneCompareRanges('lastQuarter', '2026-10-28');
    expect(r.a).toEqual({ start: '2026-07-01', end: '2026-09-30' });
    expect(r.b).toEqual({ start: '2026-04-01', end: '2026-06-30' });
  });
  it('last quarter crosses the year in January, and the first day of a quarter still means the one before', () => {
    const r = laneCompareRanges('lastQuarter', '2027-01-01');
    expect(r.a).toEqual({ start: '2026-10-01', end: '2026-12-31' });
    expect(r.b).toEqual({ start: '2026-07-01', end: '2026-09-30' });
    expect(laneCompareRanges('lastQuarter', '2026-02-15').a).toEqual({ start: '2025-10-01', end: '2025-12-31' });
  });
});

describe('Carrier Action Needed: worst carrier per lane', () => {
  it('picks the carrier with the lowest margin, ignoring loads without cost', () => {
    const ls = [
      mk('A1', { carrierName: 'GOOD CO', revenue: 1000, carrierCost: 800 }),
      mk('B1', { carrierName: 'BAD CO', revenue: 1000, carrierCost: 950 }),
      mk('B2', { carrierName: 'BAD CO', revenue: 1000, carrierCost: 970 }),
      mk('C1', { carrierName: 'NO COST', revenue: 1000, carrierCost: undefined }),
    ].map(computeLoad);
    const w = worstCarrierOn(ls)!;
    expect(w.name).toBe('BAD CO');
    expect(w.loads).toBe(2);
    expect(w.margin).toBeCloseTo(4);
  });
});

describe('QA: CL-27084 — uncovered loads stay in Exception Center in either view', () => {
  const uncovered = mk('CL-27084', { shipmentStatus: 'Tendered', carrierName: '', carrierCost: 0, revenue: 3200 });
  const loads = [uncovered, mk('B2', { shipmentStatus: 'Ready for Billing', carrierName: 'PRIME INC' }), mk('C1', { shipmentStatus: 'Canceled' })];
  it('the Locked view drops it, Exception Center does not', () => {
    expect(selectLoads(loads, baseFilters, baseFilters.dateRange, 'locked').map(l => l.loadId)).not.toContain('CL-27084');
    expect(selectExceptionLoads(loads, baseFilters).map(l => l.loadId)).toEqual(['CL-27084', 'B2']);
  });
  it('is flagged as missing carrier and does not count as 100% margin', () => {
    const [l] = selectExceptionLoads([uncovered], baseFilters);
    expect(l.carrierName).toBeFalsy();
    expect(l.marginPercent).toBeUndefined();
  });
});

describe('Katzman report: on-time basis toggle', () => {
  it('original basis scores a customer-rescheduled load against its first appointment', () => {
    const l = { onTimeDelivery: 'Excluded' as const, onTimeDeliveryActual: 'Late' as const };
    expect(deliveryStatus(l, 'fair')).toBe('Excluded');
    expect(deliveryStatus(l, 'original')).toBe('Late');
  });
});

describe('Katzman report: business-time snapshot label', () => {
  it('shows a Monday 7:45 AM ET snapshot in New York time', async () => {
    const { formatBusinessDateTime } = await import('@/lib/dates');
    expect(formatBusinessDateTime('2026-11-09T12:45:00Z')).toMatch(/11\/09\/2026, 7:45 AM EST/);
  });
});

describe('Productivity period comparison', () => {
  const f: Filters = { ...baseFilters, owners: ['Someone Else'] };
  const raw: Load[] = [
    mk('C1', { broker: 'Ana', customerName: 'Acme', pickupDate: '2026-10-20', revenue: 2000, carrierCost: 1500 }),
    mk('C2', { broker: 'Ana', customerName: 'Fresh Co', pickupDate: '2026-10-25' }),
    mk('P1', { broker: 'Ana', customerName: 'Acme', pickupDate: '2026-09-10' }),
    mk('P2', { broker: 'Ana', customerName: 'Gone Inc', pickupDate: '2026-09-12' }),
    mk('X1', { broker: 'Ben', customerName: 'Acme', pickupDate: '2026-10-20' }),
    mk('OLD', { broker: 'Ana', customerName: 'Acme', pickupDate: '2026-08-15' }),
  ];

  it('compares rolling 30 days with the previous 30, per customer, ignoring the broker filter', () => {
    const c = brokerPeriodComparison(raw, f, 'booked', 'Ana', 'rolling30', '2026-11-04');
    expect(c.current).toEqual({ start: '2026-10-06', end: '2026-11-04' });
    expect(c.previous).toEqual({ start: '2026-09-06', end: '2026-10-05' });
    expect(c.covered).toBe(true);
    expect(c.cur.loads).toBe(2);
    expect(c.prev.loads).toBe(2);
    const byName = Object.fromEntries(c.customers.map(r => [r.name, r]));
    expect(byName['Acme'].status).toBe('both');
    expect(byName['Acme'].cur.revenue).toBe(2000);
    expect(byName['Fresh Co'].status).toBe('new');
    expect(byName['Gone Inc'].status).toBe('lost');
  });

  it('flags YTD vs last year as not covered when history is missing', () => {
    const c = brokerPeriodComparison(raw, f, 'booked', 'Ana', 'ytd', '2026-11-04');
    expect(c.current).toEqual({ start: '2026-01-01', end: '2026-11-04' });
    expect(c.covered).toBe(false);
    expect(c.reason).toMatch(/historical/i);
    expect(c.prev.loads).toBe(0);
    expect(c.dataStart).toBe('2026-08-15');
  });
});

describe('check-in / check-out dwell time', () => {
  it('computes hours between check-in and check-out and ignores bad data', () => {
    expect(dwellHours('2026-11-02T11:00:00Z', '2026-11-02T12:04:00Z')).toBe(1.1);
    expect(dwellHours('2026-11-02T12:00:00Z', '2026-11-02T11:00:00Z')).toBeNull();
    expect(dwellHours(undefined, '2026-11-02T11:00:00Z')).toBeNull();
    // Sync value wins; negative sync values fall back to the timestamps
    expect(hoursAtShipperOf({ hoursAtShipper: 4.5 })).toBe(4.5);
    expect(hoursAtShipperOf({ hoursAtShipper: -1, pickupArrival: '2026-10-27T22:00:00Z', pickupDeparture: '2026-10-28T00:00:00Z' })).toBe(2);
    expect(hoursAtReceiverOf({ deliveryArrival: '2026-11-02T11:00:00Z', deliveryDeparture: '2026-11-02T14:00:00Z' })).toBe(3);
    expect(longWaitAtReceiver({ deliveryArrival: '2026-11-02T11:00:00Z', deliveryDeparture: '2026-11-02T14:00:00Z' })).toBe(true);
  });
});

describe('CSV export', () => {
  it('escapes quotes and commas, keeps "→", and makes a safe file name', async () => {
    const { toCsv, csvFilename } = await import('@/lib/csv');
    const csv = toCsv(['Lane', 'Loads'], [['Miami, FL → Bronx, NY', 3], ['Say "hi"', null]]);
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual(['"Lane","Loads"', '"Miami, FL → Bronx, NY","3"', '"Say ""hi""",""']);
    expect(csvFilename('Lane Comparison 11/03/2026 – 11/09/2026')).toBe('lane-comparison-11-03-2026-11-09-2026.csv');
  });
});

describe('QA: on-time % shows how many shipments were scored', () => {
  it('labels the scored count', () => {
    expect(scoredOf(13, 45)).toBe('13 of 45 scored');
    expect(scoredOf(1200, 1513)).toBe('1,200 of 1,513 scored');
  });

  it('flags a % based on under half the shipments (e.g. Nov 3–4: 13 of 45)', () => {
    expect(lowCoverage(13, 45)).toBe(true);
    expect(lowCoverage(30, 45)).toBe(false);
    expect(lowCoverage(0, 0)).toBe(false);
  });
});

describe('QA: loads with no customer bill count as missing revenue', () => {
  it('flags $0 revenue with a carrier cost, not a load with neither', async () => {
    const { isMissingRevenue } = await import('@/lib/computeLoads');
    expect(isMissingRevenue(mk('CL-27496', { revenue: 0, carrierCost: 4400 }))).toBe(true);
    expect(isMissingRevenue(mk('A', { revenue: undefined }))).toBe(true);
    expect(isMissingRevenue(mk('B', { revenue: 0, carrierCost: 0 }))).toBe(false);
    expect(isMissingRevenue(mk('C', { revenue: 4800, carrierCost: 4400 }))).toBe(false);
  });
});

it('QA CL-27161: missed revised date is the carrier\'s even after a move', () => {
  const l = computeLoad(rescheduled({ rescheduleReason: 'unknown', onTimeDeliveryTurvo: 'Late' }));
  expect(l.excludedFromOnTime).toBe(false);
  expect(l.delayFault).toBe('carrier');
});

describe('Notifications', () => {
  it('flags waiting users, an overdue sync, unbilled loads and missing revenue', async () => {
    const { buildNotifications } = await import('@/lib/notifications');
    const now = new Date('2026-11-16T15:00:00Z');
    const n = buildNotifications({
      now,
      pendingUsers: 2,
      lastSyncedAt: '2026-11-14T10:00:00Z',
      dataError: null,
      loads: [
        mk('A', { readyToBillDate: '2026-11-01' }),
        mk('B', { readyToBillDate: '2026-11-01', invoiceSentDate: '2026-11-02' }),
        mk('C', { revenue: 0, carrierCost: 900 }),
        mk('D', { readyToBillDate: '2026-11-01', shipmentStatus: 'Canceled' }),
      ],
    });
    expect(n.map(x => x.id)).toEqual(['pending-users', 'stale-sync', 'unbilled', 'missing-revenue']);
    expect(n[0].title).toBe('2 people are waiting for access');
    expect(n[2].title).toBe('1 load ready to bill, not invoiced');
  });

  it('is empty when everything is fine', async () => {
    const { buildNotifications } = await import('@/lib/notifications');
    const now = new Date('2026-11-16T15:00:00Z');
    expect(buildNotifications({ now, pendingUsers: 0, lastSyncedAt: '2026-11-16T10:00:00Z', dataError: null, loads: [mk('A')] })).toEqual([]);
  });
});

describe('QA: split-billed loads credit every customer (CL-27434, CL-27601)', () => {
  const split = computeLoad(mk('CL-27601', {
    customerName: 'PAR PRODUCE LLC', revenue: 10206, carrierCost: 9000, carrierName: 'Truck Co',
    customers: [{ name: 'PAR PRODUCE LLC', revenue: 4860 }, { name: 'GREENPOINT DISTRIBUTIO', revenue: 5346 }],
  }));
  const single = computeLoad(mk('S1', { customerName: 'PAR PRODUCE LLC', carrierName: 'Truck Co' }));

  it('splits revenue by what each customer is billed, and cost by the same share', () => {
    const by = splitByCustomer([split, single]);
    const green = aggregate(by.get('GREENPOINT DISTRIBUTIO')!);
    const par = aggregate(by.get('PAR PRODUCE LLC')!);
    expect(green.loads).toBe(1);
    expect(green.revenue).toBe(5346);
    expect(green.cost).toBeCloseTo(9000 * 5346 / 10206);
    expect(par.loads).toBe(2);
    expect(par.revenue).toBe(4860 + 1000);
    // Customer parts still add up to the whole load
    expect(green.revenue + par.revenue).toBe(10206 + 1000);
    expect(green.cost + par.cost).toBeCloseTo(9000 + 800);
  });

  it('a normal load keeps its one customer and full revenue', () => {
    expect(customerShares(single)).toEqual([{ name: 'PAR PRODUCE LLC', revenue: 1000, share: 1 }]);
  });

  it('clicking the second customer finds the load, with only its part', () => {
    expect(matchesFocus(split, { type: 'customer', value: 'GREENPOINT DISTRIBUTIO' })).toBe(true);
    const parts = applyFocus([split, single], { type: 'customer', value: 'GREENPOINT DISTRIBUTIO' });
    expect(parts).toHaveLength(1);
    expect(parts[0].revenue).toBe(5346);
  });
});

describe('Multi-select people filter', () => {
  const f = (owners: string[]): Filters => ({ dateRange: { start: '', end: '' }, excludedTeams: [], owners, equipmentType: 'all', search: '' });
  const raw = [
    { loadId: 'a', broker: 'Ana', revenue: 1000, carrierCost: 800 },
    { loadId: 'b', broker: 'Ben', revenue: 2000, carrierCost: 1500 },
    { loadId: 'c', broker: 'Cleo', revenue: 4000, carrierCost: 3000 },
    { loadId: 'd', broker: '', revenue: 500, carrierCost: 400 },
  ] as unknown as Load[];

  it('no one selected = whole team', () => {
    expect(raw.filter(l => matchesFilters(l, f([])))).toHaveLength(4);
  });
  it('several people = their loads combined', () => {
    const picked = raw.filter(l => matchesFilters(l, f(['Ana', 'Cleo'])));
    expect(picked.map(l => l.loadId)).toEqual(['a', 'c']);
    expect(picked.reduce((s, l) => s + (l.revenue ?? 0), 0)).toBe(5000);
  });
  it('"Unassigned" can be picked like a person', () => {
    expect(raw.filter(l => matchesFilters(l, f(['Unassigned']))).map(l => l.loadId)).toEqual(['d']);
  });
});

describe('rate pending ($0 customer bill, carrier cost in)', () => {
  const base = { loadId: 'R1', revenue: 0, carrierCost: 900, carrierName: 'ACME' } as unknown as Load;
  it('is not counted as a loss', () => {
    expect(computeLoad(base).grossProfit).toBeUndefined();
    const a = aggregate([base, { ...base, loadId: 'R2', revenue: 1000 }]);
    expect(a.finLoads).toBe(1);
    expect(a.profit).toBe(100);
  });
});

describe('on-time breakdown: customer and shipper made the carrier late (Adrian)', () => {
  // Original delivery 10/05 08:00; carrier on time at pickup in every case unless set
  const base = (extra: Partial<Load>): Load => ({
    loadId: 'B', serviceSource: 'turvo', onTimePickup: 'On Time',
    onTimeDelivery: 'Late', onTimeDeliveryTurvo: 'Late', onTimeDeliveryOriginal: 'Late',
    originalPickupAppointment: '2026-10-03T08:00:00Z', scheduledPickupDate: '2026-10-03T08:00:00Z',
    originalDeliveryAppointment: '2026-10-05T08:00:00Z', deliveryArrival: '2026-10-05T11:00:00Z', // 3h late
    ...extra,
  });

  it('slow loading with no date change is the shipper\'s, and excused', () => {
    const l = computeLoad(base({ hoursAtShipper: 6 })); // 4h over the normal 2h covers 3h late
    expect(l.delayFault).toBe('shipper');
    expect(l.excludedFromOnTime).toBe(true);
    expect(l.onTimeDelivery).toBe('Excluded');
    expect(l.delayFaultWhy).toContain('at shipper');
  });

  it('a long load that does not cover the lateness stays the carrier\'s', () => {
    const l = computeLoad(base({ hoursAtShipper: 3, deliveryArrival: '2026-10-05T20:00:00Z' })); // 1h extra, 12h late
    expect(l.delayFault).toBe('carrier');
    expect(l.excludedFromOnTime).toBe(false);
  });

  it('customer moving the pickup later is the customer\'s', () => {
    const l = computeLoad(base({ pickupRescheduled: true, scheduledPickupDate: '2026-10-03T14:00:00Z' })); // +6h
    expect(l.delayFault).toBe('customer');
    expect(l.excludedFromOnTime).toBe(true);
  });

  it('carrier late to pickup gets no excuse', () => {
    const l = computeLoad(base({ onTimePickup: 'Late', hoursAtShipper: 8 }));
    expect(l.delayFault).toBe('carrier');
    expect(l.excludedFromOnTime).toBe(false);
  });

  it('a carrier fault entered in Turvo wins over slow loading', () => {
    const l = computeLoad(base({ hoursAtShipper: 8, delayReason: 'CARRIER' }));
    expect(l.delayFault).toBe('carrier');
    expect(l.excludedFromOnTime).toBe(false);
  });

  it('fair and original now differ', () => {
    const loads = [
      computeLoad(base({ loadId: '1', onTimeDelivery: 'On Time', onTimeDeliveryTurvo: 'On Time', onTimeDeliveryOriginal: 'On Time', deliveryArrival: '2026-10-05T07:00:00Z' })),
      computeLoad(base({ loadId: '2' })),                                    // carrier
      computeLoad(base({ loadId: '3', hoursAtShipper: 7 })),                 // shipper
      computeLoad(base({ loadId: '4', pickupRescheduled: true, scheduledPickupDate: '2026-10-04T08:00:00Z' })), // customer
    ];
    const s = summarizeOtd(loads);
    expect(s.rawPct).toBe(25);
    expect(s.truePct).toBe(50);
    expect(s.excludedCustomer).toBe(1);
    expect(s.excludedShipper).toBe(1);
    expect(s.carrierLate).toBe(1);
  });
});

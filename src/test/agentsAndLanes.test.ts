import { describe, it, expect } from 'vitest';
import type { ComputedLoad, Load } from '@/types/loads';
import type { Filters } from '@/lib/filters';
import { brokerRangeComparison } from '@/lib/brokerPeriodComparison';
import { canonicalBroker, mergeBrokerAliases } from '@/lib/brokerNames';
import { topLanesByVolume } from '@/lib/topLanes';

describe('Merge duplicate agents (Ernie / Junior)', () => {
  it('maps Junior to Ernie Villagrana, any case or spacing', () => {
    expect(canonicalBroker('Junior')).toBe('Ernie Villagrana');
    expect(canonicalBroker('  JUNIOR   villagrana ')).toBe('Ernie Villagrana');
  });
  it('leaves everyone else alone', () => {
    expect(canonicalBroker('Wayne Pearson')).toBe('Wayne Pearson');
    expect(canonicalBroker(undefined)).toBeUndefined();
    const l = { loadId: '1', broker: 'Wayne Pearson' };
    expect(mergeBrokerAliases([l])[0]).toBe(l);
  });
  it('rewrites the broker on loads so they count as one person', () => {
    const out = mergeBrokerAliases([{ loadId: '1', broker: 'Junior' }, { loadId: '2', broker: 'Ernie Villagrana' }]);
    expect(new Set(out.map(l => l.broker))).toEqual(new Set(['Ernie Villagrana']));
  });
});

describe('Top lanes by volume', () => {
  const mk = (id: string, broker: string, o: string, d: string, revenue = 1000, carrierCost = 900, customerName = 'Acme') =>
    ({ loadId: id, broker, originCity: o, originState: 'AZ', destinationCity: d, destinationState: 'NY', revenue, carrierCost, customerName } as unknown as ComputedLoad);
  const loads = [
    mk('1', 'Ernie Villagrana', 'Nogales', 'Bronx'), mk('2', 'Wayne Pearson', 'Nogales', 'Bronx'), mk('3', 'Ernie Villagrana', 'Nogales', 'Bronx', 2000, 1500, 'Fresh Co'),
    mk('4', 'Adrian Ochoa', 'Yuma', 'Bronx'), mk('5', 'Adrian Ochoa', 'Yuma', 'Bronx'),
    mk('6', 'Adrian Ochoa', 'Rio Rico', 'Bronx'),
    { loadId: '7', broker: 'Adrian Ochoa' } as unknown as ComputedLoad, // no lane: ignored
  ];

  it('ranks lanes by load count and says who runs them (Nogales and Rio Rico are one lane)', () => {
    const [top, second] = topLanesByVolume(loads);
    expect(top.lane).toBe('Nogales / Rio Rico, AZ → Bronx, NY');
    expect(top.loads).toBe(4);
    expect(top.sharePct).toBeCloseTo((4 / 6) * 100);
    expect(top.agents).toEqual([{ name: 'Ernie Villagrana', loads: 2 }, { name: 'Adrian Ochoa', loads: 1 }, { name: 'Wayne Pearson', loads: 1 }]);
    expect(top.avgRate).toBeCloseTo(5000 / 4);
    expect(top.avgCost).toBeCloseTo(4200 / 4);
    expect(top.margin).toBeCloseTo((800 / 5000) * 100);
    expect(top.customers[0]).toEqual({ name: 'Acme', loads: 3 });
    expect(second.lane).toBe('Yuma, AZ → Bronx, NY');
  });
  it('respects the limit', () => {
    expect(topLanesByVolume(loads, 1)).toHaveLength(1);
  });
});

describe('Productivity: compare any two date ranges for one person', () => {
  const mk = (id: string, broker: string, date: string, customerName: string, revenue = 1000) =>
    ({ loadId: id, broker, scheduledPickupDate: date, shipmentStatus: 'Delivered', customerName, revenue, carrierCost: 800,
       originCity: 'Pharr', originState: 'TX', destinationCity: 'Bronx', destinationState: 'NY' } as unknown as Load);
  const raw = [
    mk('1', 'Ana', '2026-10-05', 'Acme'), mk('2', 'Ana', '2026-10-06', 'Acme'), mk('3', 'Ben', '2026-10-06', 'Acme'),
    mk('4', 'Ana', '2026-09-05', 'Acme'), mk('5', 'Ana', '2026-09-06', 'Fresh Co', 3000),
  ];
  const f: Filters = { dateRange: { start: '', end: '' }, excludedTeams: [], owners: ['Ben'], equipmentType: 'all', search: '' };

  it('totals and customers for both ranges, ignoring the toolbar people filter', () => {
    const c = brokerRangeComparison(raw, f, 'booked', 'Ana', { start: '2026-10-01', end: '2026-10-31' }, { start: '2026-09-05', end: '2026-09-30' });
    expect(c.cur.loads).toBe(2);
    expect(c.prev.loads).toBe(2);
    expect(c.prev.revenue).toBe(4000);
    expect(c.customers.find(r => r.name === 'Fresh Co')?.status).toBe('lost');
    expect(c.customers.find(r => r.name === 'Acme')?.status).toBe('both');
    expect(c.previousComplete).toBe(true);
  });
  it('flags a comparison period that starts before synced data', () => {
    const c = brokerRangeComparison(raw, f, 'booked', 'Ana', { start: '2026-10-01', end: '2026-10-31' }, { start: '2026-08-01', end: '2026-08-31' });
    expect(c.previousComplete).toBe(false);
    expect(c.prev.loads).toBe(0);
  });
});

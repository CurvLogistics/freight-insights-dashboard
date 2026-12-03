import { describe, it, expect } from 'vitest';
import type { ComputedLoad } from '@/types/loads';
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

  it('ranks lanes by load count and says who runs them', () => {
    const [top, second] = topLanesByVolume(loads);
    expect(top.lane).toBe('Nogales, AZ → Bronx, NY');
    expect(top.loads).toBe(3);
    expect(top.sharePct).toBeCloseTo(50);
    expect(top.agents).toEqual([{ name: 'Ernie Villagrana', loads: 2 }, { name: 'Wayne Pearson', loads: 1 }]);
    expect(top.avgRate).toBeCloseTo(4000 / 3);
    expect(top.margin).toBeCloseTo((700 / 4000) * 100);
    expect(top.customers[0]).toEqual({ name: 'Acme', loads: 2 });
    expect(second.lane).toBe('Yuma, AZ → Bronx, NY');
  });
  it('respects the limit', () => {
    expect(topLanesByVolume(loads, 1)).toHaveLength(1);
  });
});

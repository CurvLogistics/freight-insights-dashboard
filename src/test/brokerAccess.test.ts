import { describe, it, expect } from 'vitest';
import { canAccess, cleanHidden, isInternalEmail, can } from '@/auth/permissions';
import { buildLaneMarket, MIN_LANE_LOADS, type MarketLoadInput } from '@/lib/laneMarket';

describe('internal-only Admin', () => {
  it('accepts company emails only', () => {
    expect(isInternalEmail('g.someone@CurvLogistics.com', ['curvlogistics.com'])).toBe(true);
    expect(isInternalEmail('adrian@gmail.com', ['curvlogistics.com'])).toBe(false);
    expect(isInternalEmail('', ['curvlogistics.com'])).toBe(false);
  });
});

describe('Broker permissions and hidden sections', () => {
  it('Broker has no Settings page', () => {
    expect(can('user', 'page.settings')).toBe(false);
    expect(can('user', 'page.lanes')).toBe(true);
  });
  it('hidden sections are removed, except for Admin', () => {
    expect(canAccess({ role: 'user', hidden: ['page.lanes'] }, 'page.lanes')).toBe(false);
    expect(canAccess({ role: 'user', hidden: ['page.lanes'] }, 'page.dashboard')).toBe(true);
    expect(canAccess({ role: 'admin', hidden: ['page.lanes'] }, 'page.lanes')).toBe(true);
  });
  it('only hideable permissions survive', () => {
    expect(cleanHidden(['page.lanes', 'loads.all', 'nonsense', 'page.lanes'])).toEqual(['page.lanes']);
    expect(cleanHidden('page.lanes')).toEqual([]);
  });
});

describe('company lane rates', () => {
  const mk = (cost: number, broker: string): MarketLoadInput & { broker: string } => ({
    originCity: 'laredo', originState: 'tx', destinationCity: 'Chicago', destinationState: 'IL',
    equipmentType: 'Reefer', carrierName: 'ACME', carrierCost: cost, pickupDate: '2026-11-10', broker,
  });
  const mine = (l: MarketLoadInput) => (l as { broker: string }).broker === 'me';

  it('hides a lane until it has enough loads from other brokers', () => {
    const loads = [mk(1000, 'me'), mk(1100, 'me'), mk(1200, 'a'), mk(1300, 'b')];
    expect(buildLaneMarket(loads, '2026-11-01', '2026-11-30', mine).lanes).toHaveLength(0);
    const more = [...loads, ...Array.from({ length: MIN_LANE_LOADS }, () => mk(1210, 'c'))];
    expect(buildLaneMarket(more, '2026-11-01', '2026-11-30', mine).lanes.length).toBeGreaterThan(0);
  });

  it('rounds to $25, gives a range from 5 loads, and leaves out names', () => {
    const loads = [1010, 1090, 1200, 1310, 1390].map((c, i) => mk(c, `b${i}`));
    const city = buildLaneMarket(loads, '2026-11-01', '2026-11-30', () => false).lanes.find(r => r.level === 'city')!;
    expect(city.origin).toBe('Laredo, TX');
    expect(city.avgCost % 25).toBe(0);
    expect(city.typicalLow).not.toBeNull();
    expect(Object.keys(city).sort()).toEqual(['avgCost', 'destination', 'equipment', 'level', 'loads', 'medianCost', 'origin', 'typicalHigh', 'typicalLow']);
  });

  it('skips loads outside the dates, uncovered or canceled', () => {
    const loads = [
      { ...mk(1000, 'a'), pickupDate: '2026-10-01' },
      { ...mk(1000, 'a'), carrierName: '' },
      { ...mk(1000, 'a'), shipmentStatus: 'Canceled' },
    ];
    expect(buildLaneMarket(loads, '2026-11-01', '2026-11-30', () => false).lanes).toHaveLength(0);
  });
});

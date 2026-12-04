import { describe, it, expect } from 'vitest';
import type { Load } from '@/types/loads';
import type { Filters } from '@/lib/filters';
import { compareMonth, monthLabel, monthsWithData } from '@/lib/seasonal';

const mk = (id: string, date: string, revenue: number, cost: number, broker = 'Ana') =>
  ({ loadId: id, scheduledPickupDate: date, shipmentStatus: 'Delivered', revenue, carrierCost: cost, carrierName: 'X', broker,
     originCity: 'Pharr', originState: 'TX', destinationCity: 'Bronx', destinationState: 'NY' } as unknown as Load);
const f: Filters = { dateRange: { start: '2026-12-01', end: '2026-12-03' }, excludedTeams: [], owners: [], equipmentType: 'all', search: '' };

describe('Seasonal comparison: same month across years', () => {
  const loads = [
    mk('1', '2025-11-01', 1000, 900), mk('2', '2025-11-20', 1000, 900), mk('3', '2025-12-02', 500, 450), mk('4', '2025-12-20', 800, 700),
    mk('5', '2026-11-05', 2000, 1700), mk('6', '2026-11-06', 1000, 850), mk('7', '2026-11-30', 1000, 900, 'Ben'), mk('8', '2026-12-02', 600, 500),
  ];

  it('lists months with data, newest first', () => {
    expect(monthsWithData(loads)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12', '2025-11']);
    expect(monthLabel('2026-11')).toBe('November 2026');
  });

  it('compares a full month with the same month last year, ignoring the toolbar dates', () => {
    const c = compareMonth(loads, f, 'booked', '2026-11', '2026-12-03');
    expect(c.lastYearMonth).toBe('2025-11');
    expect(c.toDate).toBe(false);
    expect(c.cur.loads).toBe(3);
    expect(c.prev.loads).toBe(2);
    expect(c.cur.revenue).toBe(4000);
    expect(c.lastYearCovered).toBe(true);
  });

  it('compares the current month to date with the same days last year', () => {
    const c = compareMonth(loads, f, 'booked', '2026-12', '2026-12-03');
    expect(c.toDate).toBe(true);
    expect(c.range).toEqual({ start: '2026-12-01', end: '2026-12-03' });
    expect(c.lastYearRange).toEqual({ start: '2025-12-01', end: '2025-12-03' });
    expect([c.cur.loads, c.prev.loads]).toEqual([1, 1]); // CL 2025-12-20 is after Dec 3, so it's left out
  });

  it('keeps the other filters (e.g. one person) and flags months before our data', () => {
    const c = compareMonth(loads, { ...f, owners: ['Ben'] }, 'booked', '2026-11', '2026-12-03');
    expect(c.cur.loads).toBe(1);
    expect(compareMonth(loads, f, 'booked', '2025-11', '2026-12-03').lastYearCovered).toBe(false);
  });
});

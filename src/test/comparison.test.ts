import { describe, it, expect } from 'vitest';
import type { Load } from '@/types/loads';
import { getComparisonRange, getComparisonWindow, daysIn, MIN_PARTIAL_COVERAGE } from '@/lib/comparison';

const load = (date: string) => ({ loadId: date, scheduledPickupDate: date } as unknown as Load);

describe('prior-period comparison', () => {
  const rolling90 = { start: '2026-09-03', end: '2026-12-01' };

  it('prior window has the same length and ends the day before', () => {
    const r = getComparisonRange(rolling90, 'prior')!;
    expect(daysIn(r)).toBe(90);
    expect(r.end).toBe('2026-09-02');
    expect(r.start).toBe('2026-06-05');
  });

  it('fully synced window: covered, no scaling', () => {
    const w = getComparisonWindow(rolling90, 'prior', [load('2026-06-01'), load('2026-11-30')]);
    expect(w.covered).toBe(true);
    expect(w.partial).toBeNull();
  });

  it('history a few days short: not covered, but a scaled partial comparison is offered', () => {
    // Data starts 06/09 — 4 days after the prior window starts (the Rolling 90 case).
    const w = getComparisonWindow(rolling90, 'prior', [load('2026-06-09'), load('2026-11-30')]);
    expect(w.covered).toBe(false);
    expect(w.partial).toEqual({
      range: { start: '2026-06-09', end: '2026-09-02' },
      coveredDays: 86, totalDays: 90, scale: 90 / 86,
    });
  });

  it(`less than ${MIN_PARTIAL_COVERAGE * 100}% synced: no comparison at all`, () => {
    const w = getComparisonWindow(rolling90, 'prior', [load('2026-08-01'), load('2026-11-30')]);
    expect(w.covered).toBe(false);
    expect(w.partial).toBeNull();
  });

  it('year-over-year with no history from last year: no comparison', () => {
    const w = getComparisonWindow(rolling90, 'yoy', [load('2026-06-09')]);
    expect(w.covered).toBe(false);
    expect(w.partial).toBeNull();
    expect(w.reason).toMatch(/historical Turvo export/);
  });
});

describe('Year over year when imported history is shorter than the range', () => {
  const csvLoad = (date: string) => ({ loadId: date, scheduledPickupDate: date, serviceSource: 'csv' } as unknown as Load);
  const loads = [csvLoad('2025-11-01'), load('2026-11-30')];

  it('explains the history start (not the 180-day API limit) and offers the covered part', () => {
    const w = getComparisonWindow({ start: '2026-09-05', end: '2026-12-03' }, 'yoy', loads);
    expect(w.covered).toBe(false);
    expect(w.reason).toMatch(/imported history only goes back to 11\/01\/2025/);
    expect(w.reason).not.toMatch(/180 days/);
    expect(w.coveredPart).toEqual({ start: '2026-11-01', end: '2026-12-03' });
  });

  it('the covered part does compare', () => {
    const w = getComparisonWindow({ start: '2026-11-01', end: '2026-12-03' }, 'yoy', loads);
    expect(w.covered).toBe(true);
  });

  it('no covered part when the whole range is too early', () => {
    const w = getComparisonWindow({ start: '2026-09-01', end: '2026-10-15' }, 'yoy', loads);
    expect(w.coveredPart).toBeNull();
  });
});

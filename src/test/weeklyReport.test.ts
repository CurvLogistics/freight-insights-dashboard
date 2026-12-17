import { describe, it, expect } from 'vitest';
import type { Load } from '@/types/loads';
import { buildWeeklyReport, lastFullWeek } from '@/lib/weeklyReport';
import { renderWeeklyEmail } from '@/lib/weeklyReportEmail';

const mk = (id: string, date: string, o: Partial<Load> = {}): Load => ({
  loadId: id, scheduledPickupDate: date, shipmentStatus: 'Delivered', customerName: 'Katzman',
  carrierName: 'Sultan', originState: 'TX', destinationState: 'NY', originCity: 'Pharr', destinationCity: 'Bronx',
  revenue: 8000, carrierCost: 7000, ...o,
});

describe('lastFullWeek', () => {
  it('Monday report covers the Monday–Sunday before it', () => {
    expect(lastFullWeek('2026-12-07')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });
  it('mid-week still points at the last finished week', () => {
    expect(lastFullWeek('2026-12-10')).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(lastFullWeek('2026-12-13')).toEqual({ start: '2026-11-30', end: '2026-12-06' }); // Sunday
  });
});

describe('buildWeeklyReport', () => {
  const loads: Load[] = [
    // prior week (Nov 23–29): 2 loads, buy 7000
    mk('p1', '2026-11-24'), mk('p2', '2026-11-25'),
    // current week (Nov 30–Dec 6): 4 loads, buy 6500, one rate pending, one canceled
    mk('c1', '2026-11-30', { carrierCost: 6500 }), mk('c2', '2026-12-01', { carrierCost: 6500 }),
    mk('c3', '2026-12-06', { carrierCost: 6500 }),
    mk('c4', '2026-12-02', { revenue: 0, carrierCost: 6000 }), // customer rate not in yet
    mk('x1', '2026-12-02', { shipmentStatus: 'Canceled' }),
    mk('n1', '2026-12-07'), // next week: not counted
  ];
  const r = buildWeeklyReport(loads, '2026-12-07');

  it('totals the week like the dashboard (canceled out, rate-pending out of profit)', () => {
    expect(r.kpis.cur.loads).toBe(4);
    expect(r.kpis.cur.finLoads).toBe(3);
    expect(r.kpis.cur.profit).toBe(3 * 1500);
    expect(r.kpis.cur.avgCost).toBe(6500);
    expect(r.kpis.cur.missingRate).toBe(1);
    expect(r.kpis.prev.loads).toBe(2);
    expect(r.dataQuality.ratePending).toBe(1);
  });

  it('compares lanes with 3+ priced loads against the prior week', () => {
    expect(r.lanes).toEqual([{ lane: 'TX → NY', loads: 3, prevLoads: 2, avgBuy: 6500, prevAvgBuy: 7000, low: 6500, high: 6500 }]);
  });

  it('writes rule-based notes from the numbers', () => {
    expect(r.positives.map(n => n.title)).toEqual(expect.arrayContaining(['Volume up', 'Average truck buy down', 'Gross profit up']));
    expect(r.attention.map(n => n.title)).toContain('Rates still missing in Turvo');
  });

  it('treats a delivery more than 14 days late as a date to fix, not a late truck', () => {
    const odd = buildWeeklyReport([mk('d1', '2026-12-01', { onTimeDelivery: 'Late', minutesLate: 8759 * 60, serviceSource: 'turvo' })], '2026-12-07');
    expect(odd.dataQuality.badDates).toEqual(['d1']);
    expect(odd.service.lateLoads).toEqual([]);
  });

  it('renders an email with the week, the numbers and a link to the Insights page', () => {
    const e = renderWeeklyEmail(r, 'https://example.test/', '2026-12-07');
    expect(e.subject).toBe('Curv weekly scorecard: November 30–December 6, 2026');
    expect(e.html).toContain('href="https://example.test/?view=insights"');
    expect(e.html).toContain('TX → NY');
    expect(e.text).toContain('Shipments 4 (prior 2)');
  });
});

describe('toSimpleHtml', () => {
  it('keeps the content but drops styling, for the Outlook connector', async () => {
    const { toSimpleHtml } = await import('@/lib/weeklyReportEmail');
    const r = buildWeeklyReport([mk('a', '2026-12-01'), mk('b', '2026-11-24')], '2026-12-07');
    const s = toSimpleHtml(renderWeeklyEmail(r, 'https://example.test', '2026-12-07').html);
    expect(s).not.toMatch(/style=|<span|<body|<!--/);
    expect(s).toContain('<h1>November 30–December 6, 2026</h1>');
    expect(s).toContain('href="https://example.test/?view=insights"');
    expect(s).not.toContain('<td></td>');
  });
});

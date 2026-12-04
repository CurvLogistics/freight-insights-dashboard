import { describe, it, expect } from 'vitest';
import type { Load } from '@/types/loads';
import { splitHistory } from '@/lib/history';

const api = (id: string, date: string) => ({ loadId: id, scheduledPickupDate: date, serviceSource: 'turvo' } as Load);
const csv = (id: string, date: string) => ({ loadId: id, pickupDate: date, serviceSource: 'csv' } as Load);

describe('Imported CSV history kept separate from API data', () => {
  const loads = [api('A1', '2026-06-09'), api('A2', '2026-11-30'), csv('C1', '2025-11-03'), csv('C2', '2026-06-08'), csv('C3', '2026-06-15')];

  it('counts only API loads as the dataset', () => {
    const s = splitHistory(loads);
    expect(s.synced.map(l => l.loadId)).toEqual(['A1', 'A2']);
    expect(s.history.map(l => l.loadId)).toEqual(['C1', 'C2', 'C3']);
    expect(s.apiStart).toBe('2026-06-09');
  });

  it('uses CSV loads only for dates before the API starts', () => {
    const s = splitHistory(loads);
    expect(s.usableHistory.map(l => l.loadId)).toEqual(['C1', 'C2']); // C3 (06/15) is in the API period
    expect(s.periodLoads.map(l => l.loadId)).toEqual(['A1', 'A2', 'C1', 'C2']);
  });

  it('with no API loads (browser-only CSV upload) the CSV is the dataset', () => {
    const s = splitHistory([csv('C1', '2025-11-03')]);
    expect(s.synced).toHaveLength(1);
    expect(s.periodLoads).toHaveLength(1);
    expect(s.history).toEqual([]);
  });
});

describe('Giving imported loads with no sales rep to a person (customer + lane)', () => {
  const now = (id: string, broker: string, customerName: string, o = 'Pharr', d = 'Bronx') =>
    ({ loadId: id, broker, customerName, originCity: o, originState: 'TX', destinationCity: d, destinationState: 'NY', scheduledPickupDate: '2026-11-01', serviceSource: 'turvo', shipmentStatus: 'Delivered' } as Load);
  const old = (id: string, customerName: string, o = 'Pharr', d = 'Bronx', broker?: string) =>
    ({ loadId: id, broker, customerName, originCity: o, originState: 'TX', destinationCity: d, destinationState: 'NY', pickupDate: '2025-11-03', serviceSource: 'csv' } as Load);
  const synced = [
    now('1', 'Edis Gamayo', 'KATZMAN'), now('2', 'Edis Gamayo', 'KATZMAN'), now('3', 'Edis Gamayo', 'KATZMAN'), now('4', 'Edis Gamayo', 'KATZMAN'),
    now('5', 'Yonnier Valencia', 'KATZMAN', 'Salinas'), now('6', 'Yonnier Valencia', 'KATZMAN', 'Salinas'), now('7', 'Yonnier Valencia', 'KATZMAN', 'Salinas'),
    now('8', 'Jacob Robles', 'ACME'), now('9', 'Yonnier Valencia', 'ACME'), now('10', 'Jacob Robles', 'ACME'),
  ];

  it('uses who runs that customer on that lane today, marked as estimated', () => {
    const [a, b] = splitHistory([...synced, old('H1', 'KATZMAN'), old('H2', 'katzman ', 'SALINAS')]).usableHistory;
    expect(a).toMatchObject({ loadId: 'H1', broker: 'Edis Gamayo', brokerEstimated: true });
    expect(b).toMatchObject({ loadId: 'H2', broker: 'Yonnier Valencia', brokerEstimated: true });
  });

  it('leaves it unassigned when no one clearly runs it (under 80%) or there are too few loads', () => {
    const [a, b] = splitHistory([...synced, old('H3', 'ACME'), old('H4', 'NEW CUSTOMER')]).usableHistory;
    expect(a.broker).toBeUndefined(); // ACME: Jacob 2 of 3 = 67%
    expect(b.broker).toBeUndefined();
  });

  it('never changes a person that the export did name', () => {
    const [a] = splitHistory([...synced, old('H5', 'KATZMAN', 'Pharr', 'Bronx', 'Joy Marcocci')]).usableHistory;
    expect(a).toMatchObject({ broker: 'Joy Marcocci' });
    expect(a.brokerEstimated).toBeUndefined();
  });
});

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
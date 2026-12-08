import { describe, expect, it } from 'vitest';
import { matchesStopFilter, stopKindOf, stopRoute } from '@/lib/stops';
import type { Load } from '@/types/loads';

const l = (pickupCount?: number, deliveryCount?: number, extra: Partial<Load> = {}): Load =>
  ({ loadId: `${pickupCount}-${deliveryCount}`, pickupCount, deliveryCount, ...extra });

describe('Point-to-point vs multi-stop', () => {
  it('1 pickup + 1 delivery is point-to-point; more of either is multi-stop', () => {
    expect(stopKindOf(l(1, 1))).toBe('p2p');
    expect(stopKindOf(l(5, 1))).toBe('multi'); // CL-28225: Marina, Salinas, Kingsburg, Reedley, Arvin → Burlington
    expect(stopKindOf(l(1, 2))).toBe('multi');
    expect(stopKindOf(l())).toBe('unknown'); // synced before the sync change
  });

  it('point-to-point filter drops multi-stop, keeps loads without stop data', () => {
    expect(matchesStopFilter(l(1, 1), 'p2p')).toBe(true);
    expect(matchesStopFilter(l(5, 1), 'p2p')).toBe(false);
    expect(matchesStopFilter(l(), 'p2p')).toBe(true);
  });

  it('multi-stop filter keeps only multi-stop; All keeps everything', () => {
    expect([l(1, 1), l(5, 1), l()].filter(x => matchesStopFilter(x, 'multi')).map(x => x.loadId)).toEqual(['5-1']);
    expect([l(1, 1), l(5, 1), l()].filter(x => matchesStopFilter(x, 'all'))).toHaveLength(3);
  });

  it('shows the full route of a multi-stop load', () => {
    const stops = [
      { seq: 0, type: 'Pickup', city: 'MARINA', state: 'CA' }, { seq: 1, type: 'Pickup', city: 'SALINAS', state: 'CA' },
      { seq: 5, type: 'Delivery', city: 'Burlington', state: 'NJ' },
    ];
    expect(stopRoute(l(2, 1, { stops }))).toBe('MARINA, CA → SALINAS, CA → Burlington, NJ');
    expect(stopRoute(l(1, 1, { stops: stops.slice(1) }))).toBeNull();
  });
});

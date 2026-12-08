import type { Load } from '@/types/loads';

/**
 * Point-to-point vs multi-stop, from the stop counts the Turvo sync sends (turvo-mcp-server
 * stop_fields: pickupCount / deliveryCount / stops).
 *  - point-to-point: exactly 1 pickup and 1 delivery
 *  - multi-stop: more than one pickup or more than one delivery
 *  - unknown: the sync hasn't sent stops for this load (synced before the change, or older than
 *    Turvo's 180-day window). Counted with point-to-point so pages don't go empty, and reported.
 */
export type StopKind = 'p2p' | 'multi' | 'unknown';
export type StopFilter = 'p2p' | 'multi' | 'all';

export const STOP_FILTER_LABELS: Record<StopFilter, string> = {
  p2p: 'Point-to-point only',
  multi: 'Multi-stop only',
  all: 'All loads',
};

export function stopKindOf(l: Pick<Load, 'pickupCount' | 'deliveryCount'>): StopKind {
  if (l.pickupCount == null || l.deliveryCount == null) return 'unknown';
  return l.pickupCount <= 1 && l.deliveryCount <= 1 ? 'p2p' : 'multi';
}

export function matchesStopFilter(l: Pick<Load, 'pickupCount' | 'deliveryCount'>, f: StopFilter): boolean {
  if (f === 'all') return true;
  const k = stopKindOf(l);
  return f === 'multi' ? k === 'multi' : k !== 'multi';
}

/** "Marina, CA → Salinas, CA → … → Burlington, NJ" for a multi-stop load, or null. */
export function stopRoute(l: Pick<Load, 'stops'>): string | null {
  if (!l.stops || l.stops.length < 3) return null;
  return l.stops.map(s => [s.city, s.state].filter(Boolean).join(', ')).join(' → ');
}

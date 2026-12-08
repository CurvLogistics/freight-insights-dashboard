import type { AuthUser } from './auth.js';
import { canonicalBroker } from '../../src/lib/brokerNames.js';

const norm = (s?: string) => (s ?? '').trim().toLowerCase();

/** True when this user is the broker on the load (never for Unassigned or a user with no broker). */
export function isOwnLoad(load: { broker?: string }, user: Pick<AuthUser, 'brokerName'>): boolean {
  if (!user.brokerName || !load.broker || norm(load.broker) === 'unassigned') return false;
  return norm(load.broker) === norm(canonicalBroker(user.brokerName));
}

/** Admin + management see every load (incl. Unassigned); everyone else only loads where they're the broker. */
export function filterLoadsForUser<T extends { broker?: string }>(loads: T[], user: AuthUser): T[] {
  if (user.canSeeAll) return loads;
  if (!user.brokerName) return []; // a user without brokerName sees nothing
  return loads.filter(l => isOwnLoad(l, user));
}

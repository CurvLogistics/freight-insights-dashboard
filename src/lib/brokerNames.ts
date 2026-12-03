/**
 * One person, one name. Turvo can have the same agent under more than one name (e.g. a nickname
 * on some loads), which splits their numbers into two rows. Every load's broker is rewritten to
 * the canonical name here, before anything else sees it — server side (permissions) and in the
 * browser (CSV imports) — so filters, groups, tables and totals all treat them as one person.
 *
 * Keys are matched case-insensitively with spaces collapsed. Add a line per extra spelling.
 * No '@/' imports: this file is also imported by the Vercel API (api/loads.ts).
 */
export const BROKER_ALIASES: Record<string, string> = {
  // Ernie Villagrana also appears as "Junior" (same person).
  'junior': 'Ernie Villagrana',
  'junior villagrana': 'Ernie Villagrana',
};

const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Canonical broker name (unchanged if it has no alias). */
export function canonicalBroker(name: string | undefined | null): string | undefined {
  if (name == null) return undefined;
  const trimmed = name.trim();
  return BROKER_ALIASES[key(trimmed)] ?? trimmed;
}

/** Returns loads with broker names merged; loads that need no change are returned as is. */
export function mergeBrokerAliases<T extends { broker?: string }>(loads: T[]): T[] {
  return loads.map(l => {
    const b = canonicalBroker(l.broker);
    return b === l.broker ? l : { ...l, broker: b };
  });
}

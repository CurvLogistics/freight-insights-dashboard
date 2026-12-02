/**
 * Saved groups of people for the people filter. Picking a group selects its members, and
 * every page then shows their combined totals.
 * - Built-in groups (below) are the same for everyone; change them here.
 * - Each user's own groups are kept in their Clerk profile (see useSavedGroups).
 */
export interface PeopleGroup {
  id: string;
  name: string;
  /** Broker names exactly as on the load (ownerOf). */
  members: string[];
  builtIn?: boolean;
}

export const BUILT_IN_GROUPS: PeopleGroup[] = [
  // Agents only: Jaime Morales is deliberately not in this group.
  { id: 'agent-team', name: 'Agent team', members: ['Adrian Ochoa', 'Wayne Pearson', 'Ernie Villagrana'], builtIn: true },
];

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x));

/** The group whose members are exactly the selection (for the filter's label), if any. */
export function groupForSelection(selected: string[], groups: PeopleGroup[]): PeopleGroup | undefined {
  return selected.length > 1 ? groups.find(g => sameSet(g.members, selected)) : undefined;
}

/** Keeps only valid, de-duplicated groups (user metadata can be anything). */
export function parseGroups(value: unknown): PeopleGroup[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((g): PeopleGroup[] => {
    if (!g || typeof g.id !== 'string' || typeof g.name !== 'string' || !Array.isArray(g.members)) return [];
    const raw: unknown[] = g.members;
    const members = [...new Set(raw.filter((m): m is string => typeof m === 'string' && m.trim() !== ''))];
    return members.length > 0 && g.name.trim() ? [{ id: g.id, name: g.name.trim(), members }] : [];
  });
}

/** Adds a group, or replaces the one with the same name (case-insensitive). */
export function upsertGroup(groups: PeopleGroup[], name: string, members: string[]): PeopleGroup[] {
  const clean = name.trim();
  const existing = groups.find(g => g.name.toLowerCase() === clean.toLowerCase());
  const group: PeopleGroup = { id: existing?.id ?? `g-${Date.now().toString(36)}`, name: clean, members: [...new Set(members)] };
  return existing ? groups.map(g => (g.id === existing.id ? group : g)) : [...groups, group];
}

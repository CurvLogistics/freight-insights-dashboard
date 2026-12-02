import { describe, it, expect } from 'vitest';
import { BUILT_IN_GROUPS, groupForSelection, parseGroups, upsertGroup } from '@/lib/peopleGroups';

describe('Saved people groups', () => {
  it('Agent team is Adrian, Wayne and Ernie — not Jaime', () => {
    const agent = BUILT_IN_GROUPS.find(g => g.id === 'agent-team')!;
    expect(agent.name).toBe('Agent team');
    expect(agent.members).toEqual(['Adrian Ochoa', 'Wayne Pearson', 'Ernie Villagrana']);
    expect(agent.members).not.toContain('Jaime Morales');
  });

  it('names the selection when it matches a group, in any order', () => {
    expect(groupForSelection(['Ernie Villagrana', 'Adrian Ochoa', 'Wayne Pearson'], BUILT_IN_GROUPS)?.name).toBe('Agent team');
    expect(groupForSelection(['Adrian Ochoa', 'Wayne Pearson'], BUILT_IN_GROUPS)).toBeUndefined();
    expect(groupForSelection([], BUILT_IN_GROUPS)).toBeUndefined();
  });

  it('ignores malformed saved data', () => {
    expect(parseGroups(undefined)).toEqual([]);
    expect(parseGroups([{ id: 'a', name: ' ', members: ['X'] }, { id: 'b', name: 'B', members: [] }, 'junk'])).toEqual([]);
    expect(parseGroups([{ id: 'c', name: 'Night shift', members: ['A', 'A', 'B'] }])).toEqual([{ id: 'c', name: 'Night shift', members: ['A', 'B'] }]);
  });

  it('saving an existing name replaces that group', () => {
    const one = upsertGroup([], 'Night shift', ['A', 'B']);
    const two = upsertGroup(one, 'night shift', ['C']);
    expect(two).toHaveLength(1);
    expect(two[0]).toMatchObject({ id: one[0].id, name: 'night shift', members: ['C'] });
  });
});

import { useCallback, useMemo, useState } from 'react';
import { useUser } from '@clerk/react';
import { BUILT_IN_GROUPS, parseGroups, upsertGroup, type PeopleGroup } from '@/lib/peopleGroups';

const KEY = 'peopleGroups';

/**
 * Built-in groups plus the signed-in user's own saved groups. The user's groups live in their
 * Clerk profile (unsafeMetadata, which the user can write from the browser), so they follow them
 * to any device and nobody else sees them.
 */
export function useSavedGroups() {
  const { user } = useUser();
  const [saving, setSaving] = useState(false);
  const mine = useMemo(() => parseGroups(user?.unsafeMetadata?.[KEY]), [user?.unsafeMetadata]);
  const groups: PeopleGroup[] = useMemo(() => [...BUILT_IN_GROUPS, ...mine], [mine]);

  const write = useCallback(async (next: PeopleGroup[]) => {
    if (!user) return;
    setSaving(true);
    try {
      await user.update({ unsafeMetadata: { ...user.unsafeMetadata, [KEY]: next } });
    } finally {
      setSaving(false);
    }
  }, [user]);

  const saveGroup = useCallback((name: string, members: string[]) => write(upsertGroup(mine, name, members)), [mine, write]);
  const deleteGroup = useCallback((id: string) => write(mine.filter(g => g.id !== id)), [mine, write]);

  return { groups, saveGroup, deleteGroup, saving, canSave: !!user };
}

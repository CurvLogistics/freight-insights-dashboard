import { useCallback, useMemo } from 'react';
import { useUser } from '@clerk/react';
import { canAccess, cleanHidden, normalizeRole, type Permission } from './permissions';

export type { Role } from './permissions';

export function useRole() {
  const { user, isLoaded } = useUser();
  const meta = (user?.publicMetadata ?? {}) as {
    role?: string;
    brokerName?: string;
    hidden?: unknown;
  };

  const role = normalizeRole(meta.role);
  // Sections an admin hid for this user; keyed by value so `can` only changes when the list does
  const hiddenKey = JSON.stringify(meta.hidden ?? null);
  const hidden = useMemo(() => cleanHidden(JSON.parse(hiddenKey)), [hiddenKey]);
  /** Same check the server makes (see src/auth/permissions.ts). */
  const can = useCallback((permission: Permission) => canAccess({ role, hidden }, permission), [role, hidden]);

  return {
    isLoaded,
    role,
    can,
    brokerName: meta.brokerName,
    email: user?.primaryEmailAddress?.emailAddress,
    isAdmin: role === 'admin',
    canSeeAll: can('loads.all'),
  };
}

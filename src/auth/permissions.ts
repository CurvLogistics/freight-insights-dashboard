/**
 * Who can do what — the one list both the dashboard and the API (api/_lib/auth.ts) read.
 * Kept free of `@/` imports so the server can import it too.
 */

export const ROLES = ['admin', 'management', 'user'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = { admin: 'Admin', management: 'Management', user: 'Broker' };

/** Every page in the sidebar, in sidebar order. */
export const PAGES = {
  dashboard: 'Executive Overview',
  productivity: 'Productivity',
  service: 'Service Performance',
  lanes: 'Lane Intelligence',
  'customer-scorecard': 'Customer Scorecard',
  'carrier-scorecard': 'Carrier Scorecard',
  'cash-flow': 'Cash Flow',
  exceptions: 'Exception Center',
  insights: 'Insights',
  settings: 'Settings',
} as const;
export type PageId = keyof typeof PAGES;
export const PAGE_IDS = Object.keys(PAGES) as PageId[];

/** Data & features; pages are added below as "page.<id>". */
export const FEATURE_PERMISSIONS = {
  'loads.all': 'See all loads (otherwise only loads where they are the broker)',
  askClaude: 'Ask Claude',
  'lanes.market': 'Company lane rates (anonymized carrier cost per lane)',
  'sync.run': 'Run Turvo sync',
  'data.import': 'Import historical CSV',
  'users.manage': 'Manage users & roles',
} as const;

export type Permission = keyof typeof FEATURE_PERMISSIONS | `page.${PageId}`;

export const PERMISSIONS = {
  ...FEATURE_PERMISSIONS,
  ...(Object.fromEntries(PAGE_IDS.map(id => [`page.${id}`, PAGES[id]])) as Record<`page.${PageId}`, string>),
} as Record<Permission, string>;

const ALL_PAGES = PAGE_IDS.map(id => `page.${id}` as const);

/** Pages a Broker never sees: Cash Flow is company AR/AP, Settings has nothing for them. */
const BROKER_HIDDEN_PAGES: `page.${PageId}`[] = ['page.cash-flow', 'page.settings'];

/**
 * Admin always has everything. Broker: only loads where they're the broker (filtered on the server),
 * Ask Claude limited to their own loads, and no company figures of any kind: no company lane rates
 * ('lanes.market' is not given, so the server refuses /api/lane-rates), no Cash Flow, no Settings.
 */
export const ROLE_PERMISSIONS: Record<Exclude<Role, 'admin'>, Permission[]> = {
  management: ['loads.all', 'askClaude', ...ALL_PAGES],
  user: ['askClaude', ...ALL_PAGES.filter(p => !BROKER_HIDDEN_PAGES.includes(p))],
};

/** Clerk metadata can hold anything; unknown or missing roles are treated as Broker. */
export function normalizeRole(role: unknown): Role {
  return ROLES.includes(role as Role) ? (role as Role) : 'user';
}

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  if (role === 'admin') return true;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** Roles only a company (internal) email may hold. Checked on the server when a role is given or invited. */
export const INTERNAL_ONLY_ROLES: readonly Role[] = ['admin'];

export function isInternalEmail(email: string | null | undefined, domains: readonly string[]): boolean {
  const domain = (email ?? '').trim().toLowerCase().split('@')[1];
  return !!domain && domains.some(d => d.trim().toLowerCase() === domain);
}

/** What an admin can switch off per user (Settings → Users & roles → Sections). Never data access. */
export const HIDEABLE_PERMISSIONS: Permission[] = [...ALL_PAGES, 'askClaude', 'lanes.market'];

/** A role plus the sections hidden for this one user (Clerk public metadata `hidden`). */
export interface Access { role: Role | null | undefined; hidden?: readonly Permission[] | null }

/** Clerk metadata can hold anything: keep only known, hideable permissions, once each. */
export function cleanHidden(hidden: unknown): Permission[] {
  if (!Array.isArray(hidden)) return [];
  return [...new Set(hidden.filter((p): p is Permission => HIDEABLE_PERMISSIONS.includes(p as Permission)))];
}

/** Role permission, minus anything hidden for this user. Admin can't be restricted. */
export function canAccess(access: Access, permission: Permission): boolean {
  if (!can(access.role, permission)) return false;
  if (access.role === 'admin') return true;
  return !cleanHidden(access.hidden).includes(permission);
}

/** Only an Admin can hand out the Admin role (anyone with users.manage can give the others). */
export function canGrant(granter: { role: Role }, role: string): boolean {
  return role !== 'admin' || granter.role === 'admin';
}

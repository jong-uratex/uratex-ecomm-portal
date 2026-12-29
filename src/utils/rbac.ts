import {
  AuthUser,
  Permission,
  PortalView,
  RbacConfig,
  RbacRoleDefinition,
  UserRole,
} from '../types/portal';

export type { Permission };

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  agent: 'CS Agent',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  admin:
    'Full access including user management, RBAC configuration, Shopify credentials, token generation, and workspace reset.',
  manager:
    'Manage orders, refunds, cancellations, fulfillment, inventory audits, store sync, and view settings.',
  agent:
    'Manage customer inquiries, RMA claims, customer notes, order notes/tracking, and fulfillments.',
  viewer:
    'Read-only access to dashboards, orders, tracking, inquiries, inventory, and analytics.',
};

export const LOCKED_ADMIN_PERMISSIONS: readonly Permission[] = [
  'workspace:read',
  'settings:view',
  'shopify:credentials',
  'users:manage',
  'roles:manage',
  'workspace:reset',
];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  admin: [
    'workspace:read',
    'workspace:write',
    'orders:edit',
    'orders:fulfill',
    'orders:cancel',
    'orders:refund',
    'orders:export',
    'inquiries:resolve',
    'inquiries:templates',
    'rma:manage',
    'rma:approve',
    'customers:notes',
    'inventory:manage',
    'inventory:transfer',
    'inventory:audit',
    'analytics:view',
    'analytics:export',
    'shopify:sync',
    'shopify:credentials',
    'users:manage',
    'roles:manage',
    'settings:view',
    'workspace:reset',
  ],
  manager: [
    'workspace:read',
    'workspace:write',
    'orders:edit',
    'orders:fulfill',
    'orders:cancel',
    'orders:refund',
    'orders:export',
    'inquiries:resolve',
    'inquiries:templates',
    'rma:manage',
    'rma:approve',
    'customers:notes',
    'inventory:manage',
    'inventory:transfer',
    'inventory:audit',
    'analytics:view',
    'analytics:export',
    'shopify:sync',
    'settings:view',
  ],
  agent: [
    'workspace:read',
    'workspace:write',
    'orders:edit',
    'orders:fulfill',
    'inquiries:resolve',
    'rma:manage',
    'customers:notes',
    'analytics:view',
  ],
  viewer: ['workspace:read', 'analytics:view'],
};

export const DEFAULT_RBAC_ROLES: RbacRoleDefinition[] = [
  {
    id: 'admin',
    name: 'Admin',
    description: ROLE_DESCRIPTIONS.admin,
    isSystem: true,
    baseRole: 'admin',
    permissions: [...ROLE_PERMISSIONS.admin],
  },
  {
    id: 'manager',
    name: 'Manager',
    description: ROLE_DESCRIPTIONS.manager,
    isSystem: true,
    baseRole: 'manager',
    permissions: [...ROLE_PERMISSIONS.manager],
  },
  {
    id: 'agent',
    name: 'CS Agent',
    description: ROLE_DESCRIPTIONS.agent,
    isSystem: true,
    baseRole: 'agent',
    permissions: [...ROLE_PERMISSIONS.agent],
  },
  {
    id: 'viewer',
    name: 'Viewer',
    description: ROLE_DESCRIPTIONS.viewer,
    isSystem: true,
    baseRole: 'viewer',
    permissions: [...ROLE_PERMISSIONS.viewer],
  },
];

export interface RbacModuleAction {
  permission: Permission;
  label: string;
}

export interface RbacModuleDefinition {
  id: string;
  title: string;
  description: string;
  actions: RbacModuleAction[];
}

export const RBAC_MODULES: RbacModuleDefinition[] = [
  {
    id: 'overview',
    title: 'Operations Overview',
    description: 'View live KPIs, daily order volume charts, priority tickets, and restock alerts.',
    actions: [{ permission: 'workspace:read', label: 'View' }],
  },
  {
    id: 'orders',
    title: 'Orders & Delivery Tracking',
    description: 'Edit orders, create fulfillments, cancel orders, issue refunds, and export CSV manifests.',
    actions: [
      { permission: 'orders:edit', label: 'Create / Edit' },
      { permission: 'orders:fulfill', label: 'Fulfill' },
      { permission: 'orders:cancel', label: 'Cancel' },
      { permission: 'orders:refund', label: 'Refund' },
      { permission: 'orders:export', label: 'Export' },
    ],
  },
  {
    id: 'inquiries',
    title: 'Inquiries & Tickets',
    description: 'Reply to customer tickets, escalate overdue SLAs, and manage canned reply templates.',
    actions: [
      { permission: 'workspace:write', label: 'Reply / Create' },
      { permission: 'inquiries:resolve', label: 'Escalate / Resolve' },
      { permission: 'inquiries:templates', label: 'Manage Templates' },
    ],
  },
  {
    id: 'rma',
    title: 'Returns & Warranty RMA',
    description: 'Log return requests, size exchanges, transit defects, and 10-year warranty claims.',
    actions: [
      { permission: 'rma:manage', label: 'Create / Update' },
      { permission: 'rma:approve', label: 'Approve / Close' },
    ],
  },
  {
    id: 'customers',
    title: 'Customers',
    description: 'Add internal customer notes and manage repeat-issue follow-ups across order history.',
    actions: [{ permission: 'customers:notes', label: 'Add Notes' }],
  },
  {
    id: 'inventory',
    title: 'Inventory, Transfers & Audits',
    description: 'Adjust warehouse stock counts, create hub transfers, and commit physical cycle audits.',
    actions: [
      { permission: 'inventory:manage', label: 'Adjust Stock' },
      { permission: 'inventory:transfer', label: 'Hub Transfers' },
      { permission: 'inventory:audit', label: 'Cycle Audits' },
    ],
  },
  {
    id: 'analytics',
    title: 'Analytics & Reports',
    description: 'Inspect courier SLA trends, SKU reorder forecasts, channel breakdowns, and shift exports.',
    actions: [
      { permission: 'analytics:view', label: 'View' },
      { permission: 'analytics:export', label: 'Export' },
    ],
  },
  {
    id: 'shopify',
    title: 'Shopify Sync & Credentials',
    description: 'Run full store order and catalog syncs, store API credentials, and generate access tokens.',
    actions: [
      { permission: 'shopify:sync', label: 'Sync Store' },
      { permission: 'shopify:credentials', label: 'Credentials & Tokens' },
    ],
  },
  {
    id: 'users_rbac',
    title: 'Users & RBAC Matrix',
    description: 'Manage portal accounts, create custom roles, and toggle granular module permissions.',
    actions: [
      { permission: 'users:manage', label: 'Manage Users' },
      { permission: 'roles:manage', label: 'Edit RBAC Matrix' },
    ],
  },
  {
    id: 'settings',
    title: 'Settings & Workspace Data',
    description: 'Access store settings, sample record controls, and full demo workspace reset.',
    actions: [
      { permission: 'settings:view', label: 'View Settings' },
      { permission: 'workspace:reset', label: 'Reset Demo Data' },
    ],
  },
];

export const RBAC_MATRIX_ROWS: Array<{ label: string; permission: Permission }> = RBAC_MODULES.flatMap(
  (mod) =>
    mod.actions.map((action) => ({
      label: `${mod.title} — ${action.label}`,
      permission: action.permission,
    }))
);

export function isLockedAdminPermission(roleId: string, permission: Permission): boolean {
  return roleId === 'admin' && LOCKED_ADMIN_PERMISSIONS.includes(permission);
}

export function slugifyRoleId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (base.length >= 2) return base;
  return `role-${Math.random().toString(36).slice(2, 8)}`;
}

let activeRbacRoles: RbacRoleDefinition[] = DEFAULT_RBAC_ROLES.map((r) => ({
  ...r,
  permissions: [...r.permissions],
}));

export function setActiveRbacConfig(config: RbacConfig | null | undefined): void {
  if (!config || !Array.isArray(config.roles) || config.roles.length === 0) {
    activeRbacRoles = DEFAULT_RBAC_ROLES.map((r) => ({ ...r, permissions: [...r.permissions] }));
    return;
  }
  activeRbacRoles = config.roles.map((r) => ({ ...r, permissions: [...r.permissions] }));
}

export function getActiveRbacRoles(): RbacRoleDefinition[] {
  return activeRbacRoles;
}

export function getRoleDisplayLabel(subject: AuthUser | UserRole | undefined | null): string {
  if (!subject) return '';
  if (typeof subject === 'string') {
    const match = activeRbacRoles.find((r) => r.id === subject);
    return match?.name || ROLE_LABELS[subject] || subject;
  }
  if (subject.roleName) return subject.roleName;
  const match = activeRbacRoles.find((r) => r.id === (subject.roleId || subject.role));
  return match?.name || ROLE_LABELS[subject.role] || subject.role;
}

export function hasPermission(
  subject: AuthUser | UserRole | undefined | null,
  permission: Permission
): boolean {
  if (!subject) return false;
  if (typeof subject === 'object') {
    if (Array.isArray(subject.permissions)) {
      return subject.permissions.includes(permission);
    }
    const roleId = subject.roleId || subject.role;
    const match = activeRbacRoles.find((r) => r.id === roleId);
    if (match) return match.permissions.includes(permission);
    return ROLE_PERMISSIONS[subject.role].includes(permission);
  }
  const match = activeRbacRoles.find((r) => r.id === subject);
  if (match) return match.permissions.includes(permission);
  return ROLE_PERMISSIONS[subject].includes(permission);
}

export function canAccessView(
  subject: AuthUser | UserRole | undefined | null,
  view: PortalView
): boolean {
  if (!subject) return false;
  if (view === 'users') {
    return hasPermission(subject, 'users:manage') || hasPermission(subject, 'roles:manage');
  }
  if (view === 'security') {
    return hasPermission(subject, 'users:manage');
  }
  if (view === 'settings') return hasPermission(subject, 'settings:view');
  return true;
}

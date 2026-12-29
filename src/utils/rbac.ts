import { PortalView, UserRole } from '../types/portal';

export type Permission =
  | 'workspace:read'
  | 'workspace:write'
  | 'orders:edit'
  | 'orders:fulfill'
  | 'orders:cancel'
  | 'orders:refund'
  | 'shopify:sync'
  | 'inventory:manage'
  | 'settings:view'
  | 'shopify:credentials'
  | 'users:manage'
  | 'workspace:reset';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  agent: 'CS Agent',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  admin: 'Full access including user management, Shopify credentials, token generation, and workspace reset.',
  manager: 'Manage orders, refunds, cancellations, fulfillment, inventory audits, sync, and view settings.',
  agent: 'Manage inquiries, RMA claims, customer notes, order notes/tracking, and fulfillments.',
  viewer: 'Read-only access to dashboards, orders, tracking, inquiries, inventory, and analytics.',
};

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  admin: [
    'workspace:read',
    'workspace:write',
    'orders:edit',
    'orders:fulfill',
    'orders:cancel',
    'orders:refund',
    'shopify:sync',
    'inventory:manage',
    'settings:view',
    'shopify:credentials',
    'users:manage',
    'workspace:reset',
  ],
  manager: [
    'workspace:read',
    'workspace:write',
    'orders:edit',
    'orders:fulfill',
    'orders:cancel',
    'orders:refund',
    'shopify:sync',
    'inventory:manage',
    'settings:view',
  ],
  agent: ['workspace:read', 'workspace:write', 'orders:edit', 'orders:fulfill'],
  viewer: ['workspace:read'],
};

export function hasPermission(role: UserRole | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function canAccessView(role: UserRole | undefined | null, view: PortalView): boolean {
  if (!role) return false;
  if (view === 'users') return hasPermission(role, 'users:manage');
  if (view === 'settings') return hasPermission(role, 'settings:view');
  return true;
}

export const RBAC_MATRIX_ROWS: Array<{ label: string; permission: Permission }> = [
  { label: 'View orders, inquiries, inventory & analytics', permission: 'workspace:read' },
  { label: 'Reply to tickets, add notes & log RMAs', permission: 'workspace:write' },
  { label: 'Edit order tracking & create fulfillments', permission: 'orders:fulfill' },
  { label: 'Process order cancellations & refunds', permission: 'orders:refund' },
  { label: 'Adjust inventory, transfers & cycle counts', permission: 'inventory:manage' },
  { label: 'Trigger live Shopify store sync', permission: 'shopify:sync' },
  { label: 'Manage Shopify credentials & access tokens', permission: 'shopify:credentials' },
  { label: 'Add, edit & remove portal users', permission: 'users:manage' },
  { label: 'Reset local workspace demo data', permission: 'workspace:reset' },
];

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADMIN_SEED,
  enforceAdminLockedPermissions,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  hasPermission,
  LOCKED_ADMIN_PERMISSIONS,
  normalizeEmail,
  normalizeRbacConfig,
  normalizeRole,
  resolveUserAccess,
  sanitizePermissions,
  sanitizeRoleId,
  toPublicUser,
  validatePassword,
  verifyPassword,
} from './auth';

test('hashPassword and verifyPassword round-trip via Web Crypto PBKDF2-SHA256 with unique salts', async () => {
  const sample = 'Test-Uratex-2027!';
  const hashA = await hashPassword(sample);
  const hashB = await hashPassword(sample);

  assert.notEqual(hashA, hashB, 'Each hash must use a random salt');
  assert.ok(hashA.startsWith('pbkdf2_sha256$100000$'));
  assert.equal(await verifyPassword(sample, hashA), true);
  assert.equal(await verifyPassword(sample, hashB), true);
  assert.equal(await verifyPassword('WrongPassword1!', hashA), false);
  assert.equal(await verifyPassword('', hashA), false);
  assert.equal(await verifyPassword(sample, 'invalid-hash-format'), false);
});

test('DEFAULT_ADMIN_SEED stores only a salted PBKDF2 hash and never plaintext', () => {
  assert.equal(DEFAULT_ADMIN_SEED.email, 'jenor.ricafort@uratex.com.ph');
  assert.equal(DEFAULT_ADMIN_SEED.role, 'admin');
  const parts = DEFAULT_ADMIN_SEED.passwordHash.split('$');
  assert.equal(parts.length, 4);
  assert.equal(parts[0], 'pbkdf2_sha256');
  assert.equal(parts[1], '100000');
});

test('normalizeEmail, normalizeRole, and validatePassword enforce safe bounds', () => {
  assert.equal(normalizeEmail('  User@Uratex.COM.PH '), 'user@uratex.com.ph');
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(normalizeEmail(123), null);

  assert.equal(normalizeRole('Admin'), 'admin');
  assert.equal(normalizeRole('manager'), 'manager');
  assert.equal(normalizeRole('agent'), 'agent');
  assert.equal(normalizeRole('viewer'), 'viewer');
  assert.equal(normalizeRole('superadmin'), null);

  assert.equal(validatePassword('short'), null);
  assert.equal(validatePassword('ValidPass8'), 'ValidPass8');
  assert.equal(validatePassword('x'.repeat(200)), null);
});

test('session tokens are unique and SHA-256 hashed deterministically', async () => {
  const t1 = generateSessionToken();
  const t2 = generateSessionToken();
  assert.notEqual(t1, t2);
  assert.ok(t1.length >= 40);

  const h1 = await hashSessionToken(t1);
  const h1Again = await hashSessionToken(t1);
  const h2 = await hashSessionToken(t2);
  assert.equal(h1, h1Again);
  assert.notEqual(h1, h2);
  assert.equal(h1.length, 64);
});

test('hasPermission enforces strict RBAC matrix across admin, manager, agent, and viewer', () => {
  assert.equal(hasPermission('admin', 'users:manage'), true);
  assert.equal(hasPermission('admin', 'roles:manage'), true);
  assert.equal(hasPermission('admin', 'shopify:credentials'), true);
  assert.equal(hasPermission('admin', 'workspace:reset'), true);

  assert.equal(hasPermission('manager', 'users:manage'), false);
  assert.equal(hasPermission('manager', 'roles:manage'), false);
  assert.equal(hasPermission('manager', 'shopify:credentials'), false);
  assert.equal(hasPermission('manager', 'workspace:reset'), false);
  assert.equal(hasPermission('manager', 'orders:refund'), true);
  assert.equal(hasPermission('manager', 'inventory:manage'), true);
  assert.equal(hasPermission('manager', 'shopify:sync'), true);

  assert.equal(hasPermission('agent', 'orders:fulfill'), true);
  assert.equal(hasPermission('agent', 'orders:refund'), false);
  assert.equal(hasPermission('agent', 'orders:cancel'), false);
  assert.equal(hasPermission('agent', 'inventory:manage'), false);
  assert.equal(hasPermission('agent', 'settings:view'), false);

  assert.equal(hasPermission('viewer', 'workspace:read'), true);
  assert.equal(hasPermission('viewer', 'analytics:view'), true);
  assert.equal(hasPermission('viewer', 'workspace:write'), false);
  assert.equal(hasPermission('viewer', 'orders:edit'), false);
  assert.equal(hasPermission('viewer', 'orders:fulfill'), false);
});

test('toPublicUser omits passwordHash completely and includes resolved role metadata', () => {
  const pub = toPublicUser({
    id: 'usr-1',
    email: 'agent@uratex.com.ph',
    fullName: 'Test Agent',
    role: 'agent',
    passwordHash: 'pbkdf2_sha256$100000$abc$def',
    isActive: true,
    createdBy: 'jenor.ricafort@uratex.com.ph',
    lastLoginAt: null,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  });
  assert.equal('passwordHash' in pub, false);
  assert.equal(pub.email, 'agent@uratex.com.ph');
  assert.equal(pub.roleId, 'agent');
  assert.equal(pub.roleName, 'CS Agent');
  assert.ok(pub.permissions.includes('orders:fulfill'));
});

test('sanitizeRoleId, sanitizePermissions, and enforceAdminLockedPermissions protect against invalid inputs and lockout', () => {
  assert.equal(sanitizeRoleId('Warehouse-Lead'), 'warehouse-lead');
  assert.equal(sanitizeRoleId('a'), null);
  assert.equal(sanitizeRoleId('bad role!'), null);
  assert.equal(sanitizeRoleId('__proto__'), null);

  assert.deepEqual(
    sanitizePermissions(['workspace:read', 'bogus:perm', 'inventory:manage', 'workspace:read']),
    ['workspace:read', 'inventory:manage']
  );

  const locked = enforceAdminLockedPermissions('admin', ['orders:edit']);
  for (const perm of LOCKED_ADMIN_PERMISSIONS) {
    assert.ok(locked.includes(perm), `admin must always keep ${perm}`);
  }
  assert.ok(locked.includes('orders:edit'));

  const agentPerms = enforceAdminLockedPermissions('agent', ['orders:edit']);
  assert.deepEqual(agentPerms, ['orders:edit']);
});

test('normalizeRbacConfig strips unsafe keys and resolves custom role overrides cleanly', () => {
  const cfg = normalizeRbacConfig({
    roles: [
      {
        id: 'admin',
        name: 'Admin',
        description: 'Super',
        baseRole: 'admin',
        permissions: ['orders:edit'],
      },
      {
        id: 'warehouse-coord',
        name: 'Warehouse Coordinator',
        description: 'Stock and hub transfers',
        baseRole: 'agent',
        permissions: ['workspace:read', 'inventory:manage', 'inventory:transfer', 'not:real'],
      },
    ],
    userRoleOverrides: {
      'usr-wh-1': 'warehouse-coord',
      'usr-bad-role': 'nonexistent',
      __proto__: 'warehouse-coord',
      constructor: 'warehouse-coord',
      'usr-sys': 'admin',
    },
  });

  const adminRole = cfg.roles.find((r) => r.id === 'admin');
  assert.ok(adminRole?.permissions.includes('roles:manage'));
  assert.ok(adminRole?.permissions.includes('users:manage'));

  const whRole = cfg.roles.find((r) => r.id === 'warehouse-coord');
  assert.equal(whRole?.isSystem, false);
  assert.equal(whRole?.baseRole, 'agent');
  assert.deepEqual(whRole?.permissions, ['workspace:read', 'inventory:manage', 'inventory:transfer']);

  assert.deepEqual(Object.keys(cfg.userRoleOverrides), ['usr-wh-1']);

  const access = resolveUserAccess({ id: 'usr-wh-1', role: 'agent' }, cfg);
  assert.equal(access.roleId, 'warehouse-coord');
  assert.equal(access.roleName, 'Warehouse Coordinator');
  assert.ok(access.permissions.includes('inventory:transfer'));
  assert.equal(access.permissions.includes('orders:refund'), false);
});

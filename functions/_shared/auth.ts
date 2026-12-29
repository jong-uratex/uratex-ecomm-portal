import { D1Database, jsonResponse, ShopifyEnv } from './shopify';

export type UserRole = 'admin' | 'manager' | 'agent' | 'viewer';

export type Permission =
  | 'workspace:read'
  | 'workspace:write'
  | 'orders:edit'
  | 'orders:fulfill'
  | 'orders:cancel'
  | 'orders:refund'
  | 'orders:export'
  | 'inquiries:resolve'
  | 'inquiries:templates'
  | 'rma:manage'
  | 'rma:approve'
  | 'customers:notes'
  | 'inventory:manage'
  | 'inventory:transfer'
  | 'inventory:audit'
  | 'analytics:view'
  | 'analytics:export'
  | 'shopify:sync'
  | 'shopify:credentials'
  | 'users:manage'
  | 'roles:manage'
  | 'settings:view'
  | 'workspace:reset';

export interface RbacRoleDefinition {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  baseRole: UserRole;
  permissions: Permission[];
}

export interface RbacConfig {
  roles: RbacRoleDefinition[];
  userRoleOverrides: Record<string, string>;
  updatedAt: string;
}

export interface AuthEnv extends ShopifyEnv {
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  DB?: D1Database;
}

export interface StoredUserRecord {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  passwordHash: string;
  isActive: boolean;
  createdBy: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  roleId: string;
  roleName: string;
  permissions: Permission[];
  isActive: boolean;
  createdBy: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_ADMIN_SEED = {
  id: 'usr-admin-jenor',
  email: 'jenor.ricafort@uratex.com.ph',
  fullName: 'Jenor Ricafort',
  role: 'admin' as UserRole,
  // Salted PBKDF2-SHA256 hash (100k iterations); override via ADMIN_PASSWORD env secret or in-app password change.
  passwordHash:
    'pbkdf2_sha256$100000$NwKIAa+TcsNJDSYNWoOFpw==$bF72Vkzq0QjAsrZmlaHGSSr2xZUnn7J+dsT4158Wc8g=',
};

export const VALID_ROLES: ReadonlySet<UserRole> = new Set(['admin', 'manager', 'agent', 'viewer']);
export const SAFE_ROLE_ID_REGEX = /^[a-z0-9][a-z0-9_-]{1,47}$/;
export const RBAC_SNAPSHOT_ID = 'rbac_config';

export const ALL_PERMISSIONS: readonly Permission[] = [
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
];

export const VALID_PERMISSIONS: ReadonlySet<Permission> = new Set(ALL_PERMISSIONS);

export const LOCKED_ADMIN_PERMISSIONS: readonly Permission[] = [
  'workspace:read',
  'settings:view',
  'shopify:credentials',
  'users:manage',
  'roles:manage',
  'workspace:reset',
];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  admin: [...ALL_PERMISSIONS],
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

export const DEFAULT_RBAC_ROLES: readonly RbacRoleDefinition[] = [
  {
    id: 'admin',
    name: 'Admin',
    description:
      'Full access including user management, RBAC configuration, Shopify credentials, token generation, and workspace reset.',
    isSystem: true,
    baseRole: 'admin',
    permissions: [...ROLE_PERMISSIONS.admin],
  },
  {
    id: 'manager',
    name: 'Manager',
    description:
      'Manage orders, refunds, cancellations, fulfillment, inventory audits, store sync, and view settings.',
    isSystem: true,
    baseRole: 'manager',
    permissions: [...ROLE_PERMISSIONS.manager],
  },
  {
    id: 'agent',
    name: 'CS Agent',
    description:
      'Manage customer inquiries, RMA claims, customer notes, order notes/tracking, and fulfillments.',
    isSystem: true,
    baseRole: 'agent',
    permissions: [...ROLE_PERMISSIONS.agent],
  },
  {
    id: 'viewer',
    name: 'Viewer',
    description:
      'Read-only access to dashboards, orders, tracking, inquiries, inventory, and analytics.',
    isSystem: true,
    baseRole: 'viewer',
    permissions: [...ROLE_PERMISSIONS.viewer],
  },
];

export function createDefaultRbacConfig(): RbacConfig {
  return {
    roles: DEFAULT_RBAC_ROLES.map((r) => ({ ...r, permissions: [...r.permissions] })),
    userRoleOverrides: {},
    updatedAt: new Date(0).toISOString(),
  };
}

export const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
const PBKDF2_ITERATIONS = 100000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_OVERRIDE_KEY_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;
const MAX_CUSTOM_ROLES = 20;

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function sanitizeRoleId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!SAFE_ROLE_ID_REGEX.test(cleaned)) return null;
  return cleaned;
}

export function sanitizePermissions(raw: unknown): Permission[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<Permission>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_PERMISSIONS.has(item as Permission)) {
      seen.add(item as Permission);
    }
  }
  return Array.from(seen);
}

export function enforceAdminLockedPermissions(roleId: string, permissions: Permission[]): Permission[] {
  if (roleId !== 'admin') return permissions;
  const set = new Set<Permission>(permissions);
  for (const locked of LOCKED_ADMIN_PERMISSIONS) {
    set.add(locked);
  }
  return Array.from(set);
}

export function normalizeRbacConfig(raw: unknown): RbacConfig {
  const defaults = createDefaultRbacConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as { roles?: unknown; userRoleOverrides?: unknown; updatedAt?: unknown };

  const rolesById = new Map<string, RbacRoleDefinition>();
  for (const sys of DEFAULT_RBAC_ROLES) {
    rolesById.set(sys.id, { ...sys, permissions: [...sys.permissions] });
  }

  if (Array.isArray(obj.roles)) {
    let customCount = 0;
    for (const candidate of obj.roles) {
      if (!candidate || typeof candidate !== 'object') continue;
      const r = candidate as Record<string, unknown>;
      const id = sanitizeRoleId(r.id);
      if (!id) continue;

      const isSystem = VALID_ROLES.has(id as UserRole);
      if (!isSystem && customCount >= MAX_CUSTOM_ROLES) continue;

      const existingSys = isSystem ? rolesById.get(id) : undefined;
      const rawName = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
      const rawDesc = typeof r.description === 'string' ? r.description.trim().slice(0, 220) : '';
      const baseRole = isSystem
        ? (id as UserRole)
        : normalizeRole(r.baseRole) || 'viewer';
      const perms = enforceAdminLockedPermissions(id, sanitizePermissions(r.permissions));

      rolesById.set(id, {
        id,
        name: rawName || existingSys?.name || id,
        description: rawDesc || existingSys?.description || '',
        isSystem,
        baseRole,
        permissions: perms,
      });

      if (!isSystem) customCount += 1;
    }
  }

  const cleanOverrides: Record<string, string> = {};
  if (obj.userRoleOverrides && typeof obj.userRoleOverrides === 'object' && !Array.isArray(obj.userRoleOverrides)) {
    for (const [userId, roleId] of Object.entries(obj.userRoleOverrides as Record<string, unknown>)) {
      if (
        userId === '__proto__' ||
        userId === 'constructor' ||
        userId === 'prototype' ||
        !SAFE_OVERRIDE_KEY_REGEX.test(userId)
      ) {
        continue;
      }
      const safeRole = sanitizeRoleId(roleId);
      if (safeRole && rolesById.has(safeRole) && !VALID_ROLES.has(safeRole as UserRole)) {
        cleanOverrides[userId] = safeRole;
      }
    }
  }

  return {
    roles: Array.from(rolesById.values()),
    userRoleOverrides: cleanOverrides,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : defaults.updatedAt,
  };
}

export function resolveRoleDefinition(
  roleInput: string | null | undefined,
  config?: RbacConfig | null
): RbacRoleDefinition | null {
  if (!roleInput) return null;
  const safeId = sanitizeRoleId(roleInput);
  if (!safeId) return null;
  const roles = config?.roles || DEFAULT_RBAC_ROLES;
  return roles.find((r) => r.id === safeId) || null;
}

export function resolveUserAccess(
  user: Pick<StoredUserRecord, 'id' | 'role'>,
  config?: RbacConfig | null
): { roleId: string; roleName: string; permissions: Permission[] } {
  const safeConfig = config || createDefaultRbacConfig();
  const overrideRoleId = Object.prototype.hasOwnProperty.call(safeConfig.userRoleOverrides, user.id)
    ? safeConfig.userRoleOverrides[user.id]
    : undefined;
  const resolved =
    (overrideRoleId ? resolveRoleDefinition(overrideRoleId, safeConfig) : null) ||
    resolveRoleDefinition(user.role, safeConfig) ||
    DEFAULT_RBAC_ROLES.find((r) => r.id === user.role) ||
    DEFAULT_RBAC_ROLES[3];

  return {
    roleId: resolved.id,
    roleName: resolved.name,
    permissions: enforceAdminLockedPermissions(resolved.id, [...resolved.permissions]),
  };
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 200 || !EMAIL_REGEX.test(email)) return null;
  return email;
}

export function normalizeRole(raw: unknown): UserRole | null {
  if (typeof raw !== 'string') return null;
  const role = raw.trim().toLowerCase() as UserRole;
  return VALID_ROLES.has(role) ? role : null;
}

export function validatePassword(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length < MIN_PASSWORD_LENGTH || raw.length > MAX_PASSWORD_LENGTH) return null;
  return raw;
}

export function toPublicUser(user: StoredUserRecord, config?: RbacConfig | null): PublicUser {
  const access = resolveUserAccess(user, config);
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    roleId: access.roleId,
    roleName: access.roleName,
    permissions: access.permissions,
    isActive: user.isActive,
    createdBy: user.createdBy,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Web Crypto PBKDF2-SHA256 password hashing (compatible with Cloudflare Workers and Node 22+).
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations: PBKDF2_ITERATIONS,
    },
    key,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 500000) return false;

  try {
    const salt = base64ToBytes(parts[2]);
    const expectedB64 = parts[3];
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: salt as BufferSource,
        iterations,
      },
      key,
      256
    );
    const actualB64 = bytesToBase64(new Uint8Array(derived));
    return timingSafeEqualString(actualB64, expectedB64);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return bytesToHex(new Uint8Array(digest));
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (token.length < 20 || token.length > 256) return null;
  return token;
}

export function generateUserId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `usr-${bytesToHex(bytes)}`;
}

interface RawUserRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  password_hash: string;
  is_active: number;
  created_by: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapUserRow(row: RawUserRow): StoredUserRecord {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: normalizeRole(row.role) || 'viewer',
    passwordHash: row.password_hash,
    isActive: Number(row.is_active) === 1,
    createdBy: row.created_by,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function ensureSeedAdminD1(env: AuthEnv): Promise<void> {
  if (!env.DB) return;
  const existing = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first<{ cnt: number }>();
  const envAdminEmail = normalizeEmail(env.ADMIN_EMAIL) || DEFAULT_ADMIN_SEED.email;
  const envAdminPassword = typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.trim().length > 0
    ? env.ADMIN_PASSWORD.trim()
    : '';

  const nowIso = new Date().toISOString();

  if (!existing || Number(existing.cnt) === 0) {
    const hash = envAdminPassword ? await hashPassword(envAdminPassword) : DEFAULT_ADMIN_SEED.passwordHash;
    await env.DB.prepare(
      `INSERT OR IGNORE INTO users (
        id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, 'admin', ?, 1, 'system-seed', NULL, ?, ?)`
    )
      .bind(DEFAULT_ADMIN_SEED.id, envAdminEmail, DEFAULT_ADMIN_SEED.fullName, hash, nowIso, nowIso)
      .run();
  }
}

export async function findUserByEmailD1(db: D1Database, email: string): Promise<StoredUserRecord | null> {
  const row = await db
    .prepare(
      `SELECT id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
       FROM users
       WHERE LOWER(email) = LOWER(?)`
    )
    .bind(email)
    .first<RawUserRow>();
  return row ? mapUserRow(row) : null;
}

export async function findUserByIdD1(db: D1Database, userId: string): Promise<StoredUserRecord | null> {
  const row = await db
    .prepare(
      `SELECT id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
       FROM users
       WHERE id = ?`
    )
    .bind(userId)
    .first<RawUserRow>();
  return row ? mapUserRow(row) : null;
}

export async function readRbacConfigD1(db: D1Database): Promise<RbacConfig> {
  try {
    const row = await db
      .prepare('SELECT state_json, updated_at FROM workspace_snapshots WHERE id = ?')
      .bind(RBAC_SNAPSHOT_ID)
      .first<{ state_json: string; updated_at: string }>();
    if (!row?.state_json) {
      return createDefaultRbacConfig();
    }
    const parsed = JSON.parse(row.state_json) as Record<string, unknown>;
    return normalizeRbacConfig({ ...parsed, updatedAt: row.updated_at || parsed.updatedAt });
  } catch {
    return createDefaultRbacConfig();
  }
}

export async function saveRbacConfigD1(db: D1Database, config: RbacConfig): Promise<RbacConfig> {
  const nowIso = new Date().toISOString();
  const clean = normalizeRbacConfig({ ...config, updatedAt: nowIso });
  const serialized = JSON.stringify({
    roles: clean.roles,
    userRoleOverrides: clean.userRoleOverrides,
    updatedAt: clean.updatedAt,
  });

  await db
    .prepare(
      `INSERT INTO workspace_snapshots (id, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
    )
    .bind(RBAC_SNAPSHOT_ID, serialized, clean.updatedAt)
    .run();

  return clean;
}

export async function listUsersD1(db: D1Database, rbacConfig?: RbacConfig): Promise<PublicUser[]> {
  const config = rbacConfig || (await readRbacConfigD1(db));
  const { results = [] } = await db
    .prepare(
      `SELECT id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
       FROM users
       ORDER BY created_at ASC`
    )
    .all<RawUserRow>();
  return results.map((r) => toPublicUser(mapUserRow(r), config));
}

export async function countActiveAdminsD1(db: D1Database): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1`)
    .first<{ cnt: number }>();
  return Number(row?.cnt || 0);
}

export async function createSessionD1(db: D1Database, userId: string): Promise<{ token: string; expiresAt: string }> {
  const token = generateSessionToken();
  const tokenHash = await hashSessionToken(token);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  await db
    .prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, userId, expiresAt, nowIso)
    .run();

  return { token, expiresAt };
}

export async function getSessionUserD1(db: D1Database, token: string): Promise<StoredUserRecord | null> {
  const tokenHash = await hashSessionToken(token);
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.role, u.password_hash, u.is_active,
              u.created_by, u.last_login_at, u.created_at, u.updated_at, s.expires_at
       FROM auth_sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first<RawUserRow & { expires_at: string }>();

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  const user = mapUserRow(row);
  if (!user.isActive) {
    return null;
  }
  return user;
}

export async function deleteSessionD1(db: D1Database, token: string): Promise<void> {
  const tokenHash = await hashSessionToken(token);
  await db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(tokenHash).run();
}

export async function deleteUserSessionsD1(db: D1Database, userId: string, exceptToken?: string): Promise<void> {
  if (exceptToken) {
    const keepHash = await hashSessionToken(exceptToken);
    await db
      .prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?')
      .bind(userId, keepHash)
      .run();
    return;
  }
  await db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(userId).run();
}

export async function requireAuth(
  context: { request: Request; env: AuthEnv },
  requiredPermission?: Permission
): Promise<{ ok: true; user: PublicUser; token: string } | { ok: false; response: Response }> {
  const token = extractBearerToken(context.request);
  if (!token) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Authentication required. Please sign in.' }, 401),
    };
  }
  if (!context.env.DB) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Cloudflare D1 database binding (DB) is required for authenticated API requests.' },
        503
      ),
    };
  }

  let user: StoredUserRecord | null = null;
  try {
    user = await getSessionUserD1(context.env.DB, token);
  } catch (err) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Unable to verify session. Ensure migrations/0003_auth_rbac.sql has been applied.',
        },
        500
      ),
    };
  }

  if (!user) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Your session has expired or is invalid. Please sign in again.' }, 401),
    };
  }

  const rbacConfig = await readRbacConfigD1(context.env.DB);
  const publicUser = toPublicUser(user, rbacConfig);

  if (requiredPermission && !publicUser.permissions.includes(requiredPermission)) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'You do not have permission to perform this action.' },
        403
      ),
    };
  }

  return { ok: true, user: publicUser, token };
}

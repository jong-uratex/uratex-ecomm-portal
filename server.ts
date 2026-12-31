import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildPublicCredentialsStatus,
  getShopifyConfig,
  hasReadAllOrdersScope,
  normalizeShopifyOrder,
  normalizeShopifyOrderEvent,
  normalizeShopifyProductVariants,
  normalizeStoreDomain,
  requestShopifyClientCredentialsToken,
  SAFE_API_VERSION_REGEX,
  SAFE_ORDER_ID_REGEX,
  SAFE_PAGE_INFO_REGEX,
  SAFE_SKU_REGEX,
  sanitizeCancelBody,
  sanitizeFulfillmentBody,
  sanitizeIsoDateParam,
  sanitizeOrderPatchBody,
  sanitizeRefundBody,
  ShopifyConfig,
  shopifyRequest,
  StoredShopifyCredentials,
  verifyShopifyHmac,
} from './functions/_shared/shopify';
import {
  BlockedIpEntry,
  isValidIpAddress,
  MAX_AUDIT_ENTRIES,
  MAX_TRAFFIC_ENTRIES,
  prependBounded,
  SecurityAuditEntry,
  SecuritySettings,
  TrafficHit,
} from './functions/_shared/securityLog';
import {
  createDefaultRbacConfig,
  DEFAULT_ADMIN_SEED,
  enforceAdminLockedPermissions,
  generateSessionToken,
  generateUserId,
  hashPassword,
  hashSessionToken,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
  normalizeRole,
  Permission,
  PublicUser,
  RbacConfig,
  RbacRoleDefinition,
  resolveRoleDefinition,
  resolveUserAccess,
  sanitizePermissions,
  sanitizeRoleId,
  SESSION_TTL_MS,
  StoredUserRecord,
  toPublicUser,
  VALID_ROLES,
  validatePassword,
  verifyPassword,
} from './functions/_shared/auth';

const SAFE_USER_ID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;

function timingSafeTextEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let mismatch = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    mismatch |= ca ^ cb;
  }
  return mismatch === 0;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // In-memory store for local Express preview only (no plaintext secret files written to disk).
  // When deployed to Cloudflare Pages, /functions/api/shopify/credentials/* persists to D1.
  let memoryCredentials: StoredShopifyCredentials | null = null;
  let memoryRbacConfig: RbacConfig = createDefaultRbacConfig();
  const memoryUsers = new Map<string, StoredUserRecord>();
  const memorySessions = new Map<string, { userId: string; expiresAt: number }>();

  const seedNow = new Date().toISOString();
  const initialAdminEmail = normalizeEmail(process.env.ADMIN_EMAIL) || DEFAULT_ADMIN_SEED.email;
  memoryUsers.set(DEFAULT_ADMIN_SEED.id, {
    id: DEFAULT_ADMIN_SEED.id,
    email: initialAdminEmail,
    fullName: DEFAULT_ADMIN_SEED.fullName,
    role: 'admin',
    passwordHash: DEFAULT_ADMIN_SEED.passwordHash,
    isActive: true,
    createdBy: 'system-seed',
    lastLoginAt: null,
    createdAt: seedNow,
    updatedAt: seedNow,
  });

  const findMemoryUserByEmail = (email: string): StoredUserRecord | null => {
    const target = email.toLowerCase();
    for (const user of memoryUsers.values()) {
      if (user.email.toLowerCase() === target) return user;
    }
    return null;
  };

  const countMemoryActiveAdmins = (): number => {
    let count = 0;
    for (const user of memoryUsers.values()) {
      if (user.role === 'admin' && user.isActive) count += 1;
    }
    return count;
  };

  const revokeMemoryUserSessions = (userId: string, exceptHash?: string) => {
    for (const [hash, sess] of memorySessions.entries()) {
      if (sess.userId === userId && hash !== exceptHash) {
        memorySessions.delete(hash);
      }
    }
  };

  const extractExpressBearer = (req: Request): string | null => {
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    if (token.length < 20 || token.length > 256) return null;
    return token;
  };

  const requireExpressAuth = async (
    req: Request,
    res: Response,
    permission?: Permission
  ): Promise<{ user: PublicUser; tokenHash: string } | null> => {
    const token = extractExpressBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return null;
    }
    const tokenHash = await hashSessionToken(token);
    const sess = memorySessions.get(tokenHash);
    if (!sess || sess.expiresAt <= Date.now()) {
      memorySessions.delete(tokenHash);
      res.status(401).json({ error: 'Your session has expired or is invalid. Please sign in again.' });
      return null;
    }
    const user = memoryUsers.get(sess.userId);
    if (!user || !user.isActive) {
      memorySessions.delete(tokenHash);
      res.status(401).json({ error: 'Your account is inactive or no longer exists.' });
      return null;
    }
    const publicUser = toPublicUser(user, memoryRbacConfig);
    if (permission && !publicUser.permissions.includes(permission)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return null;
    }
    return { user: publicUser, tokenHash };
  };

  const resolveExpressShopifyConfig = (): ShopifyConfig => {
    const base = getShopifyConfig(process.env);
    if (memoryCredentials) {
      const token = memoryCredentials.accessToken.trim() || base.accessToken;
      return {
        storeDomain: memoryCredentials.storeUrl || base.storeDomain,
        apiVersion: memoryCredentials.apiVersion || base.apiVersion,
        hasToken: token.length > 0,
        accessToken: token,
        webhookSecret: base.webhookSecret,
      };
    }
    return base;
  };

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Register raw body parser for webhook HMAC-SHA256 verification before express.json()
  app.post(
    '/api/shopify/webhooks',
    express.raw({ type: '*/*', limit: '512kb' }),
    async (req: Request, res: Response) => {
      const config = getShopifyConfig(process.env);
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
          ? req.body
          : '';
      const topic = String(req.headers['x-shopify-topic'] || 'unknown').slice(0, 80);
      const shopDomain = String(req.headers['x-shopify-shop-domain'] || '').slice(0, 120);
      const hmacHeader = String(req.headers['x-shopify-hmac-sha256'] || '');

      if (!config.webhookSecret) {
        res.status(503).json({
          error:
            'SHOPIFY_WEBHOOK_SECRET is not configured. Configure it in server Secrets (or Cloudflare Pages Secrets) to accept live webhooks.',
        });
        return;
      }

      const valid = await verifyShopifyHmac(rawBody, hmacHeader, config.webhookSecret);
      if (!valid) {
        res.status(401).json({ error: 'Invalid webhook HMAC signature.' });
        return;
      }

      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        res.status(400).json({ error: 'Invalid JSON webhook body.' });
        return;
      }

      const orderRef = String(parsed.name || parsed.order_id || parsed.id || '').slice(0, 64);
      const eventId = `wh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const receivedAt = new Date().toISOString();

      res.json({
        accepted: true,
        id: eventId,
        topic,
        shopDomain,
        orderRef,
        persistedToD1: false,
        receivedAt,
      });
    }
  );

  app.use(express.json({ limit: '950kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', runtime: 'node-express', timestamp: new Date().toISOString() });
  });

  // --- Auth & RBAC routes (mirrors Cloudflare Pages Functions + D1) ---
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    res.json({
      d1Bound: false,
      hasUsers: memoryUsers.size > 0,
      needsSetup: memoryUsers.size === 0,
    });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      email?: unknown;
      password?: unknown;
    };
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) {
      res.status(400).json({ error: 'Please enter both your email address and password.' });
      return;
    }

    const user = findMemoryUserByEmail(email);
    const envAdminEmail = normalizeEmail(process.env.ADMIN_EMAIL) || DEFAULT_ADMIN_SEED.email;
    const envAdminPassword = (process.env.ADMIN_PASSWORD || '').trim();

    let valid = false;
    if (envAdminPassword && email === envAdminEmail && timingSafeTextEqual(password, envAdminPassword)) {
      valid = true;
    } else if (user) {
      valid = await verifyPassword(password, user.passwordHash);
    }

    if (!user || !valid) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({ error: 'This account has been deactivated. Contact your administrator.' });
      return;
    }

    const nowIso = new Date().toISOString();
    user.lastLoginAt = nowIso;
    user.updatedAt = nowIso;

    const token = generateSessionToken();
    const tokenHash = await hashSessionToken(token);
    const expiresAtMs = Date.now() + SESSION_TTL_MS;
    memorySessions.set(tokenHash, { userId: user.id, expiresAt: expiresAtMs });

    const publicUser = toPublicUser(user, memoryRbacConfig);
    res.json({
      token,
      expiresAt: new Date(expiresAtMs).toISOString(),
      user: publicUser,
      permissions: publicUser.permissions,
    });
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const token = extractExpressBearer(req);
    if (token) {
      const tokenHash = await hashSessionToken(token);
      memorySessions.delete(tokenHash);
    }
    res.json({ signedOut: true });
  });

  app.get('/api/auth/me', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res);
    if (!auth) return;
    res.json({ user: auth.user, permissions: auth.user.permissions });
  });

  app.post('/api/auth/change-password', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res);
    if (!auth) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      currentPassword?: unknown;
      newPassword?: unknown;
    };
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = validatePassword(body.newPassword);
    if (!currentPassword) {
      res.status(400).json({ error: 'Current password is required.' });
      return;
    }
    if (!newPassword) {
      res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
      return;
    }

    const user = memoryUsers.get(auth.user.id);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const ok = await verifyPassword(currentPassword, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    user.passwordHash = await hashPassword(newPassword);
    user.updatedAt = new Date().toISOString();
    revokeMemoryUserSessions(user.id, auth.tokenHash);
    res.json({ updated: true, message: 'Your password has been updated.' });
  });

  app.get('/api/roles', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res);
    if (!auth) return;
    res.json({ config: memoryRbacConfig });
  });

  app.put('/api/roles', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'roles:manage');
    if (!auth) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      roles?: unknown;
    };
    if (!Array.isArray(body.roles) || body.roles.length === 0) {
      res.status(400).json({ error: 'At least one role definition is required.' });
      return;
    }

    const existingById = new Map(memoryRbacConfig.roles.map((r) => [r.id, r]));
    const nextRoles: RbacRoleDefinition[] = [];
    const seenIds = new Set<string>();
    let customCount = 0;

    for (const candidate of body.roles) {
      if (!candidate || typeof candidate !== 'object') {
        res.status(400).json({ error: 'Invalid role entry in payload.' });
        return;
      }
      const r = candidate as Record<string, unknown>;
      const id = sanitizeRoleId(r.id);
      if (!id) {
        res.status(400).json({
          error: 'Role IDs must be 2–48 lowercase letters, numbers, hyphens, or underscores.',
        });
        return;
      }
      if (seenIds.has(id)) {
        res.status(400).json({ error: `Duplicate role ID "${id}".` });
        return;
      }
      seenIds.add(id);

      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
      if (!name) {
        res.status(400).json({ error: `Role "${id}" must have a display name.` });
        return;
      }
      const description = typeof r.description === 'string' ? r.description.trim().slice(0, 220) : '';
      const isSystem = VALID_ROLES.has(id as 'admin' | 'manager' | 'agent' | 'viewer');
      if (!isSystem) {
        customCount += 1;
        if (customCount > 20) {
          res.status(400).json({ error: 'Maximum of 20 custom roles reached.' });
          return;
        }
      }

      const baseRole = isSystem
        ? (id as 'admin' | 'manager' | 'agent' | 'viewer')
        : normalizeRole(r.baseRole) || existingById.get(id)?.baseRole || 'viewer';
      const permissions = enforceAdminLockedPermissions(id, sanitizePermissions(r.permissions));
      nextRoles.push({ id, name, description, isSystem, baseRole, permissions });
    }

    for (const sysId of ['admin', 'manager', 'agent', 'viewer'] as const) {
      if (!seenIds.has(sysId)) {
        const existingSys = existingById.get(sysId);
        if (existingSys) {
          nextRoles.push(existingSys);
          seenIds.add(sysId);
        }
      }
    }

    const assignedRoleCounts = new Map<string, number>();
    for (const user of memoryUsers.values()) {
      const access = resolveUserAccess(user, memoryRbacConfig);
      if (!VALID_ROLES.has(access.roleId as 'admin' | 'manager' | 'agent' | 'viewer')) {
        assignedRoleCounts.set(access.roleId, (assignedRoleCounts.get(access.roleId) || 0) + 1);
      }
    }
    for (const [assignedId, count] of assignedRoleCounts.entries()) {
      if (!seenIds.has(assignedId)) {
        const removed = existingById.get(assignedId);
        res.status(409).json({
          error: `Cannot delete role "${removed?.name || assignedId}" while ${count} user(s) are assigned to it.`,
        });
        return;
      }
    }

    const nextOverrides: Record<string, string> = {};
    for (const [userId, overrideRoleId] of Object.entries(memoryRbacConfig.userRoleOverrides)) {
      if (
        seenIds.has(overrideRoleId) &&
        !VALID_ROLES.has(overrideRoleId as 'admin' | 'manager' | 'agent' | 'viewer')
      ) {
        nextOverrides[userId] = overrideRoleId;
      }
    }

    memoryRbacConfig = {
      roles: nextRoles,
      userRoleOverrides: nextOverrides,
      updatedAt: new Date().toISOString(),
    };

    res.json({ config: memoryRbacConfig, message: 'RBAC roles and permissions saved.' });
  });

  let memoryTraffic: TrafficHit[] = [];
  let memoryAuditLog: SecurityAuditEntry[] = [];
  let memoryBlockedIps: BlockedIpEntry[] = [];
  let memorySecuritySettings: SecuritySettings = {
    loggingMode: 'security_only',
    updatedAt: '',
    updatedBy: 'system',
  };

  app.get('/api/security', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;
    res.json({
      d1Bound: false,
      traffic: memoryTraffic,
      auditLog: memoryAuditLog,
      blockedIps: memoryBlockedIps,
      settings: memorySecuritySettings,
    });
  });

  app.post('/api/security', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      action?: unknown;
      ip?: unknown;
      reason?: unknown;
      loggingMode?: unknown;
    };
    const action = typeof body.action === 'string' ? body.action : '';
    const nowIso = new Date().toISOString();
    const actorIp = String(req.headers['x-forwarded-for'] || req.ip || '127.0.0.1')
      .split(',')[0]
      .trim();

    if (action === 'block_ip') {
      const ip = typeof body.ip === 'string' ? body.ip.trim() : '';
      if (!isValidIpAddress(ip)) {
        res.status(400).json({ error: 'Please provide a valid IPv4 or IPv6 address.' });
        return;
      }
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 180) : '';
      memoryBlockedIps = prependBounded(
        memoryBlockedIps.filter((b) => b.ip !== ip),
        { ip, reason: reason || 'Manually blocked', blockedBy: auth.user.email, blockedAt: nowIso },
        200
      );
      memoryAuditLog = prependBounded(
        memoryAuditLog,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          category: 'firewall',
          severity: 'warning',
          actor: auth.user.email,
          ip: actorIp,
          action: 'Blocked IP address',
          detail: `Blocked ${ip} (${reason || 'manual block'}).`,
        },
        MAX_AUDIT_ENTRIES
      );
      res.json({ ok: true, blockedIps: memoryBlockedIps, auditLog: memoryAuditLog });
      return;
    }

    if (action === 'unblock_ip') {
      const ip = typeof body.ip === 'string' ? body.ip.trim() : '';
      if (!isValidIpAddress(ip)) {
        res.status(400).json({ error: 'Please provide a valid IPv4 or IPv6 address.' });
        return;
      }
      memoryBlockedIps = memoryBlockedIps.filter((b) => b.ip !== ip);
      memoryAuditLog = prependBounded(
        memoryAuditLog,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          category: 'firewall',
          severity: 'info',
          actor: auth.user.email,
          ip: actorIp,
          action: 'Unblocked IP address',
          detail: `Removed block for ${ip}.`,
        },
        MAX_AUDIT_ENTRIES
      );
      res.json({ ok: true, blockedIps: memoryBlockedIps, auditLog: memoryAuditLog });
      return;
    }

    if (action === 'update_settings') {
      const mode = body.loggingMode === 'all' ? 'all' : 'security_only';
      memorySecuritySettings = { loggingMode: mode, updatedAt: nowIso, updatedBy: auth.user.email };
      memoryAuditLog = prependBounded(
        memoryAuditLog,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          category: 'security',
          severity: 'info',
          actor: auth.user.email,
          ip: actorIp,
          action: 'Updated traffic logging mode',
          detail: `Set logging mode to ${mode === 'all' ? 'All requests' : 'Security-related traffic only'}.`,
        },
        MAX_AUDIT_ENTRIES
      );
      res.json({ ok: true, settings: memorySecuritySettings, auditLog: memoryAuditLog });
      return;
    }

    if (action === 'clear_traffic') {
      memoryTraffic = memoryTraffic.slice(0, 0).slice(0, MAX_TRAFFIC_ENTRIES);
      memoryAuditLog = prependBounded(
        memoryAuditLog,
        {
          id: `aud-${Date.now()}`,
          timestamp: nowIso,
          category: 'security',
          severity: 'warning',
          actor: auth.user.email,
          ip: actorIp,
          action: 'Cleared Live Traffic feed',
          detail: 'Cleared stored live traffic log rows.',
        },
        MAX_AUDIT_ENTRIES
      );
      res.json({ ok: true, traffic: memoryTraffic, auditLog: memoryAuditLog });
      return;
    }

    res.status(400).json({ error: 'Unsupported security action.' });
  });

  app.patch('/api/auth/profile', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      fullName?: unknown;
      email?: unknown;
    };
    const stored = memoryUsers.get(auth.user.id);
    if (!stored) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const nextFullName =
      typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : stored.fullName;
    const nextEmail =
      typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().toLowerCase()
        : stored.email;
    if (nextFullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (nextEmail !== stored.email) {
      const clash = Array.from(memoryUsers.values()).find(
        (u) => u.email === nextEmail && u.id !== stored.id
      );
      if (clash) {
        res.status(409).json({ error: 'Another account already uses that email address.' });
        return;
      }
    }
    const nowIso = new Date().toISOString();
    const updated = { ...stored, fullName: nextFullName, email: nextEmail, updatedAt: nowIso };
    memoryUsers.set(stored.id, updated);
    res.json({
      updated: true,
      user: toPublicUser(updated, memoryRbacConfig),
      message: 'Your account details have been updated.',
    });
  });

  app.get('/api/security/sessions', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;
    const currentPrefix = auth.tokenHash.slice(0, 16);
    const sessions = Array.from(memorySessions.entries())
      .filter(([, sess]) => sess.expiresAt > Date.now())
      .map(([hash, sess]) => {
        const user = memoryUsers.get(sess.userId);
        return {
          sessionId: hash.slice(0, 16),
          userId: sess.userId,
          email: user?.email || 'unknown',
          fullName: user?.fullName || 'Unknown User',
          role: user?.role || 'viewer',
          createdAt: new Date(sess.expiresAt - 1000 * 60 * 60 * 24).toISOString(),
          expiresAt: new Date(sess.expiresAt).toISOString(),
          ip: '127.0.0.1',
          country: 'PH',
          city: 'Local Preview',
          userAgent: String(req.headers['user-agent'] || ''),
          isCurrent: hash.slice(0, 16) === currentPrefix,
        };
      });
    res.json({ d1Bound: false, sessions });
  });

  app.post('/api/security/sessions', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      action?: unknown;
      sessionId?: unknown;
      userId?: unknown;
    };
    const action = typeof body.action === 'string' ? body.action : '';
    const currentPrefix = auth.tokenHash.slice(0, 16);
    if (action === 'revoke_session' && typeof body.sessionId === 'string') {
      const target = body.sessionId.trim().toLowerCase();
      for (const hash of Array.from(memorySessions.keys())) {
        if (hash.slice(0, 16) === target) memorySessions.delete(hash);
      }
    } else if (action === 'revoke_user_sessions' && typeof body.userId === 'string') {
      const keep = body.userId === auth.user.id ? currentPrefix : null;
      for (const [hash, sess] of Array.from(memorySessions.entries())) {
        if (sess.userId === body.userId && (!keep || hash.slice(0, 16) !== keep)) {
          memorySessions.delete(hash);
        }
      }
    } else {
      res.status(400).json({ error: 'Unsupported session action.' });
      return;
    }
    const sessions = Array.from(memorySessions.entries())
      .filter(([, sess]) => sess.expiresAt > Date.now())
      .map(([hash, sess]) => {
        const user = memoryUsers.get(sess.userId);
        return {
          sessionId: hash.slice(0, 16),
          userId: sess.userId,
          email: user?.email || 'unknown',
          fullName: user?.fullName || 'Unknown User',
          role: user?.role || 'viewer',
          createdAt: new Date(sess.expiresAt - 1000 * 60 * 60 * 24).toISOString(),
          expiresAt: new Date(sess.expiresAt).toISOString(),
          ip: '127.0.0.1',
          country: 'PH',
          city: 'Local Preview',
          userAgent: String(req.headers['user-agent'] || ''),
          isCurrent: hash.slice(0, 16) === currentPrefix,
        };
      });
    res.json({ ok: true, sessions });
  });

  app.get('/api/shopify/webhooks/log', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'settings:view');
    if (!auth) return;
    res.json({ d1Bound: false, events: [], summary: { total: 0, synced: 0, failed: 0, ignored: 0 } });
  });

  app.post('/api/shopify/webhooks/retry', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'shopify:credentials');
    if (!auth) return;
    res.json({ ok: true, retried: 0, succeeded: 0, failed: 0, results: [] });
  });

  app.get('/api/users', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;
    const users = Array.from(memoryUsers.values()).map((u) => toPublicUser(u, memoryRbacConfig));
    res.json({ users });
  });

  app.post('/api/users', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      email?: unknown;
      fullName?: unknown;
      role?: unknown;
      roleId?: unknown;
      password?: unknown;
    };
    const email = normalizeEmail(body.email);
    if (!email) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
    if (!fullName) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    const requestedRoleKey =
      typeof body.roleId === 'string' && body.roleId.trim()
        ? body.roleId.trim()
        : typeof body.role === 'string'
          ? body.role.trim()
          : '';
    const resolvedRole = resolveRoleDefinition(requestedRoleKey, memoryRbacConfig);
    if (!resolvedRole) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }
    const password = validatePassword(body.password);
    if (!password) {
      res.status(400).json({ error: `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
      return;
    }
    if (findMemoryUserByEmail(email)) {
      res.status(409).json({ error: 'A user with this email address already exists.' });
      return;
    }

    const id = generateUserId();
    const passwordHash = await hashPassword(password);
    const nowIso = new Date().toISOString();
    const created: StoredUserRecord = {
      id,
      email,
      fullName,
      role: resolvedRole.baseRole,
      passwordHash,
      isActive: true,
      createdBy: auth.user.email,
      lastLoginAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    memoryUsers.set(id, created);
    if (!resolvedRole.isSystem) {
      memoryRbacConfig = {
        ...memoryRbacConfig,
        userRoleOverrides: {
          ...memoryRbacConfig.userRoleOverrides,
          [id]: resolvedRole.id,
        },
        updatedAt: nowIso,
      };
    }
    res.status(201).json({
      user: toPublicUser(created, memoryRbacConfig),
      message: `Created ${resolvedRole.name} account for ${fullName}.`,
    });
  });

  app.patch('/api/users/:userId', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;

    const userId = String(req.params.userId || '').trim();
    if (!SAFE_USER_ID_REGEX.test(userId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const target = memoryUsers.get(userId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const currentAccess = resolveUserAccess(target, memoryRbacConfig);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      fullName?: unknown;
      role?: unknown;
      roleId?: unknown;
      isActive?: unknown;
      password?: unknown;
    };
    const nextFullName =
      typeof body.fullName === 'string' && body.fullName.trim()
        ? body.fullName.trim().slice(0, 120)
        : target.fullName;

    const requestedRoleKey =
      body.roleId !== undefined
        ? String(body.roleId || '').trim()
        : body.role !== undefined
          ? String(body.role || '').trim()
          : currentAccess.roleId;

    const nextResolvedRole = resolveRoleDefinition(requestedRoleKey, memoryRbacConfig);
    if (!nextResolvedRole) {
      res.status(400).json({ error: 'Invalid role specified.' });
      return;
    }
    const nextBaseRole = nextResolvedRole.baseRole;
    const nextIsActive = typeof body.isActive === 'boolean' ? body.isActive : target.isActive;

    if (target.id === auth.user.id && (nextResolvedRole.id !== 'admin' || !nextIsActive)) {
      res.status(400).json({ error: 'You cannot remove your own admin role or deactivate your own account.' });
      return;
    }
    if (target.role === 'admin' && target.isActive && (nextBaseRole !== 'admin' || !nextIsActive)) {
      if (countMemoryActiveAdmins() <= 1) {
        res.status(400).json({ error: 'At least one active administrator account is required.' });
        return;
      }
    }

    let passwordChanged = false;
    if (typeof body.password === 'string' && body.password.length > 0) {
      const validPass = validatePassword(body.password);
      if (!validPass) {
        res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
        return;
      }
      target.passwordHash = await hashPassword(validPass);
      passwordChanged = true;
    }

    const roleChanged = nextResolvedRole.id !== currentAccess.roleId || nextBaseRole !== target.role;
    const nowIso = new Date().toISOString();
    target.fullName = nextFullName;
    target.role = nextBaseRole;
    target.isActive = nextIsActive;
    target.updatedAt = nowIso;

    const nextOverrides = { ...memoryRbacConfig.userRoleOverrides };
    if (nextResolvedRole.isSystem) {
      delete nextOverrides[target.id];
    } else {
      nextOverrides[target.id] = nextResolvedRole.id;
    }
    memoryRbacConfig = {
      ...memoryRbacConfig,
      userRoleOverrides: nextOverrides,
      updatedAt: nowIso,
    };

    if (!nextIsActive || passwordChanged || roleChanged) {
      revokeMemoryUserSessions(target.id, target.id === auth.user.id ? auth.tokenHash : undefined);
    }

    res.json({
      user: toPublicUser(target, memoryRbacConfig),
      message: `Updated ${target.fullName}.`,
    });
  });

  app.delete('/api/users/:userId', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'users:manage');
    if (!auth) return;

    const userId = String(req.params.userId || '').trim();
    if (!SAFE_USER_ID_REGEX.test(userId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (userId === auth.user.id) {
      res.status(400).json({ error: 'You cannot delete your own account.' });
      return;
    }
    const target = memoryUsers.get(userId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role === 'admin' && target.isActive && countMemoryActiveAdmins() <= 1) {
      res.status(400).json({ error: 'Cannot delete the last active administrator.' });
      return;
    }
    revokeMemoryUserSessions(target.id);
    memoryUsers.delete(target.id);
    if (Object.prototype.hasOwnProperty.call(memoryRbacConfig.userRoleOverrides, target.id)) {
      const nextOverrides = { ...memoryRbacConfig.userRoleOverrides };
      delete nextOverrides[target.id];
      memoryRbacConfig = {
        ...memoryRbacConfig,
        userRoleOverrides: nextOverrides,
        updatedAt: new Date().toISOString(),
      };
    }
    res.json({ deleted: true, id: target.id, message: `Deleted account ${target.email}.` });
  });

  // D1 workspace endpoints mirror Cloudflare Pages Functions (graceful local fallback in Node dev)
  app.get('/api/workspace', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'workspace:read');
    if (!auth) return;
    res.json({
      d1Bound: false,
      state: null,
      webhookEvents: [],
      message:
        'Cloudflare D1 binding (DB) is active when deployed on Cloudflare Pages. Using browser local workspace mode.',
    });
  });

  app.put('/api/workspace', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'workspace:write');
    if (!auth) return;
    res.json({
      d1Bound: false,
      saved: false,
      message: 'Cloudflare D1 binding (DB) is not configured in local Express preview.',
    });
  });

  app.get('/api/shopify/credentials', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'shopify:credentials');
    if (!auth) return;
    const encryptionEnabled = Boolean((process.env.TOKEN_ENCRYPTION_KEY || '').trim());
    const envStoreUrl = normalizeStoreDomain(process.env.SHOPIFY_STORE_DOMAIN || '') || 'uratex-philippines.myshopify.com';
    const envApiVersion = SAFE_API_VERSION_REGEX.test((process.env.SHOPIFY_API_VERSION || '').trim())
      ? (process.env.SHOPIFY_API_VERSION || '').trim()
      : '2025-01';

    if (memoryCredentials) {
      res.json(
        buildPublicCredentialsStatus(memoryCredentials, {
          d1Bound: false,
          encryptionEnabled,
          source: 'memory',
        })
      );
      return;
    }

    const envCreds: StoredShopifyCredentials = {
      storeUrl: envStoreUrl,
      apiVersion: envApiVersion,
      clientId: (process.env.SHOPIFY_CLIENT_ID || '').trim(),
      clientSecret: (process.env.SHOPIFY_CLIENT_SECRET || '').trim(),
      accessToken: (process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim(),
      tokenScope: '',
      tokenExpiresIn: null,
      tokenExpiresAt: null,
      tokenGeneratedAt: null,
      updatedAt: null,
    };
    const hasAnyEnv = Boolean(envCreds.clientId || envCreds.clientSecret || envCreds.accessToken);
    res.json(
      buildPublicCredentialsStatus(envCreds, {
        d1Bound: false,
        encryptionEnabled,
        source: hasAnyEnv ? 'env' : 'none',
      })
    );
  });

  app.put('/api/shopify/credentials', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'shopify:credentials');
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      storeUrl?: unknown;
      clientId?: unknown;
      clientSecret?: unknown;
      apiVersion?: unknown;
    };

    const storeUrl = normalizeStoreDomain(typeof body.storeUrl === 'string' ? body.storeUrl : '');
    if (!storeUrl) {
      res.status(400).json({
        error: 'Please provide a valid Shopify store URL (for example: uratex-philippines.myshopify.com).',
      });
      return;
    }

    const clientId = typeof body.clientId === 'string' ? body.clientId.trim().slice(0, 200) : '';
    if (!clientId) {
      res.status(400).json({ error: 'Client ID is required.' });
      return;
    }

    const rawApiVersion = typeof body.apiVersion === 'string' ? body.apiVersion.trim() : '2025-01';
    const apiVersion = SAFE_API_VERSION_REGEX.test(rawApiVersion) ? rawApiVersion : '2025-01';
    const incomingSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim().slice(0, 300) : '';

    const clientSecret =
      incomingSecret || memoryCredentials?.clientSecret || (process.env.SHOPIFY_CLIENT_SECRET || '').trim();
    if (!clientSecret) {
      res.status(400).json({
        error: 'Client secret is required when saving credentials for the first time.',
      });
      return;
    }

    const credentialsChanged =
      memoryCredentials &&
      (memoryCredentials.storeUrl !== storeUrl ||
        memoryCredentials.clientId !== clientId ||
        (incomingSecret.length > 0 && incomingSecret !== memoryCredentials.clientSecret));

    memoryCredentials = {
      storeUrl,
      apiVersion,
      clientId,
      clientSecret,
      accessToken: credentialsChanged ? '' : memoryCredentials?.accessToken || '',
      tokenScope: credentialsChanged ? '' : memoryCredentials?.tokenScope || '',
      tokenExpiresIn: credentialsChanged ? null : memoryCredentials?.tokenExpiresIn ?? null,
      tokenExpiresAt: credentialsChanged ? null : memoryCredentials?.tokenExpiresAt || null,
      tokenGeneratedAt: credentialsChanged ? null : memoryCredentials?.tokenGeneratedAt || null,
      updatedAt: new Date().toISOString(),
    };

    res.json(
      buildPublicCredentialsStatus(memoryCredentials, {
        d1Bound: false,
        encryptionEnabled: Boolean((process.env.TOKEN_ENCRYPTION_KEY || '').trim()),
        source: 'memory',
        message:
          'Credentials saved in server memory for this local preview session. Deploy on Cloudflare Pages with D1 bound to persist in the database.',
      })
    );
  });

  app.delete('/api/shopify/credentials', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'shopify:credentials');
    if (!auth) return;
    memoryCredentials = null;
    const envStoreUrl = normalizeStoreDomain(process.env.SHOPIFY_STORE_DOMAIN || '') || 'uratex-philippines.myshopify.com';
    const envApiVersion = SAFE_API_VERSION_REGEX.test((process.env.SHOPIFY_API_VERSION || '').trim())
      ? (process.env.SHOPIFY_API_VERSION || '').trim()
      : '2025-01';
    res.json(
      buildPublicCredentialsStatus(
        {
          storeUrl: envStoreUrl,
          apiVersion: envApiVersion,
          clientId: '',
          clientSecret: '',
          accessToken: '',
          tokenScope: '',
          tokenExpiresIn: null,
          tokenExpiresAt: null,
          tokenGeneratedAt: null,
          updatedAt: null,
        },
        {
          d1Bound: false,
          encryptionEnabled: Boolean((process.env.TOKEN_ENCRYPTION_KEY || '').trim()),
          source: 'none',
          message: 'Stored credentials and token cleared from local preview session.',
        }
      )
    );
  });

  app.post('/api/shopify/credentials/token', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'shopify:credentials');
    if (!auth) return;
    const storeUrl =
      memoryCredentials?.storeUrl ||
      normalizeStoreDomain(process.env.SHOPIFY_STORE_DOMAIN || '') ||
      '';
    const clientId = (memoryCredentials?.clientId || process.env.SHOPIFY_CLIENT_ID || '').trim();
    const clientSecret = (memoryCredentials?.clientSecret || process.env.SHOPIFY_CLIENT_SECRET || '').trim();
    const apiVersion =
      memoryCredentials?.apiVersion ||
      (SAFE_API_VERSION_REGEX.test((process.env.SHOPIFY_API_VERSION || '').trim())
        ? (process.env.SHOPIFY_API_VERSION || '').trim()
        : '2025-01');

    if (!storeUrl || !clientId || !clientSecret) {
      res.status(400).json({
        error:
          'No complete credentials found. Save store_url, client_id, and client_secret first before generating a token.',
      });
      return;
    }

    const tokenResult = await requestShopifyClientCredentialsToken({
      storeUrl,
      clientId,
      clientSecret,
    });

    if (!tokenResult.ok) {
      res.status(tokenResult.status).json({ error: tokenResult.error });
      return;
    }

    const nowIso = new Date().toISOString();
    memoryCredentials = {
      storeUrl,
      apiVersion,
      clientId,
      clientSecret,
      accessToken: tokenResult.accessToken,
      tokenScope: tokenResult.scope,
      tokenExpiresIn: tokenResult.expiresIn,
      tokenExpiresAt: tokenResult.expiresAt,
      tokenGeneratedAt: nowIso,
      updatedAt: nowIso,
    };

    res.json(
      buildPublicCredentialsStatus(memoryCredentials, {
        d1Bound: false,
        encryptionEnabled: Boolean((process.env.TOKEN_ENCRYPTION_KEY || '').trim()),
        source: 'memory',
        message:
          'Generated Shopify access token and stored in server memory (persists in Cloudflare D1 once deployed).',
      })
    );
  });

  app.get('/api/shopify/status', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'workspace:read');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    if (!config.hasToken) {
      res.json({
        configured: false,
        connected: false,
        mode: 'local-workspace',
        storeDomain: config.storeDomain,
        apiVersion: config.apiVersion,
        webhookSecretConfigured: Boolean(config.webhookSecret),
        message:
          'No Shopify Admin API access token is stored yet. Generate one in Settings after installing the app on your store (or set SHOPIFY_ADMIN_ACCESS_TOKEN in server environment variables).',
      });
      return;
    }

    const result = await shopifyRequest(config, '/shop.json');
    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 600 ? 502 : 500).json({
        configured: true,
        connected: false,
        mode: 'error',
        storeDomain: config.storeDomain,
        apiVersion: config.apiVersion,
        webhookSecretConfigured: Boolean(config.webhookSecret),
        message: result.error || 'Unable to verify Shopify Admin API connection.',
      });
      return;
    }

    const shopData = (result.data as { shop?: Record<string, unknown> })?.shop || {};
    res.json({
      configured: true,
      connected: true,
      mode: 'live',
      storeDomain: config.storeDomain,
      apiVersion: config.apiVersion,
      webhookSecretConfigured: Boolean(config.webhookSecret),
      shopName: String(shopData.name || 'Uratex Philippines'),
      currency: String(shopData.currency || 'PHP'),
      timezone: String(shopData.iana_timezone || 'Asia/Manila'),
      message: 'Connected to live Shopify Admin API.',
    });
  });

  app.get('/api/shopify/orders', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'workspace:read');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'any';
    const limitParam = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);

    if (!config.hasToken) {
      res.json({
        live: false,
        storeDomain: config.storeDomain,
        orders: [],
        message: 'Live Shopify credentials not set. Using workspace order dataset.',
      });
      return;
    }

    const allowedStatuses = new Set(['any', 'open', 'closed', 'cancelled']);
    const safeStatus = allowedStatuses.has(statusParam) ? statusParam : 'any';
    const queryParams = new URLSearchParams({
      status: safeStatus,
      limit: String(limitParam),
    });

    if (search) {
      queryParams.set('name', search);
    }

    const result = await shopifyRequest(config, `/orders.json?${queryParams.toString()}`);
    if (!result.ok) {
      res.status(502).json({
        live: false,
        error: result.error || 'Failed to fetch orders from Shopify.',
        orders: [],
      });
      return;
    }

    const rawOrders = (result.data as { orders?: Record<string, unknown>[] })?.orders || [];
    res.json({
      live: true,
      storeDomain: config.storeDomain,
      syncedAt: new Date().toISOString(),
      orders: rawOrders.map((o) => normalizeShopifyOrder(o)),
    });
  });

  app.get('/api/shopify/inventory', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'workspace:read');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    if (!config.hasToken) {
      res.json({
        live: false,
        storeDomain: config.storeDomain,
        levels: [],
        message: 'Live Shopify credentials not set. Using workspace inventory quantities.',
      });
      return;
    }

    const result = await shopifyRequest(config, '/products.json?limit=50');
    if (!result.ok) {
      res.status(502).json({ live: false, error: result.error || 'Failed to pull Shopify inventory.' });
      return;
    }

    const products = (result.data as { products?: Array<Record<string, unknown>> })?.products || [];
    const levels: Array<{ sku: string; onHand: number; title: string; variant: string; inventoryItemId: string }> = [];

    for (const product of products) {
      const variants = Array.isArray(product.variants) ? product.variants : [];
      for (const v of variants) {
        const variant = v as Record<string, unknown>;
        const sku = String(variant.sku || '').trim();
        if (!sku) continue;
        levels.push({
          sku,
          onHand: Math.max(0, Number(variant.inventory_quantity || 0)),
          title: String(product.title || 'Uratex Product'),
          variant: String(variant.title || 'Standard'),
          inventoryItemId: String(variant.inventory_item_id || ''),
        });
      }
    }

    res.json({
      live: true,
      storeDomain: config.storeDomain,
      syncedAt: new Date().toISOString(),
      levels,
    });
  });

  app.post('/api/shopify/inventory', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'inventory:manage');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      sku?: unknown;
      onHand?: unknown;
      locationId?: unknown;
    };

    const sku = String(body.sku || '').trim();
    const onHand = Number(body.onHand);
    if (!SAFE_SKU_REGEX.test(sku) || !Number.isFinite(onHand) || onHand < 0) {
      res.status(400).json({ error: 'Valid SKU and non-negative onHand quantity are required.' });
      return;
    }

    if (!config.hasToken) {
      res.json({
        live: false,
        pushed: true,
        sku,
        onHand: Math.round(onHand),
        message: `Inventory count for ${sku} recorded (${Math.round(onHand)} units). Configure SHOPIFY_ADMIN_ACCESS_TOKEN for live push.`,
      });
      return;
    }

    let locationId = typeof body.locationId === 'string' ? body.locationId.trim() : '';
    if (!locationId) {
      const locRes = await shopifyRequest(config, '/locations.json');
      const locations = (locRes.data as { locations?: Array<{ id?: number }> })?.locations || [];
      if (locations[0]?.id) {
        locationId = String(locations[0].id);
      }
    }

    const prodRes = await shopifyRequest(config, '/products.json?limit=100');
    const products = (prodRes.data as { products?: Array<Record<string, unknown>> })?.products || [];
    let inventoryItemId = '';
    for (const product of products) {
      const variants = Array.isArray(product.variants) ? product.variants : [];
      const match = variants.find(
        (v) => String((v as Record<string, unknown>).sku || '').trim().toLowerCase() === sku.toLowerCase()
      ) as Record<string, unknown> | undefined;
      if (match?.inventory_item_id) {
        inventoryItemId = String(match.inventory_item_id);
        break;
      }
    }

    if (!locationId || !inventoryItemId) {
      res.status(404).json({ live: false, error: `SKU ${sku} or primary Shopify location not found.` });
      return;
    }

    const setRes = await shopifyRequest(config, '/inventory_levels/set.json', {
      method: 'POST',
      body: JSON.stringify({
        location_id: Number(locationId),
        inventory_item_id: Number(inventoryItemId),
        available: Math.round(onHand),
      }),
    });

    if (!setRes.ok) {
      res.status(502).json({ live: false, error: setRes.error || 'Failed to push stock to Shopify.' });
      return;
    }

    res.json({
      live: true,
      pushed: true,
      sku,
      onHand: Math.round(onHand),
      message: `Pushed ${Math.round(onHand)} units for ${sku} to Shopify.`,
    });
  });

  app.post('/api/shopify/sync', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'shopify:sync');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    if (!config.hasToken) {
      res.json({
        live: false,
        storeDomain: config.storeDomain,
        syncedAt: new Date().toISOString(),
        ordersCount: 0,
        productsCount: 0,
        skusCount: 0,
        orders: [],
        inventory: [],
        hasMore: false,
        nextPageInfo: null,
        message:
          'No Shopify Admin API access token is stored yet. Generate one in Settings after installing the app on your store.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      resource?: unknown;
      pageInfo?: unknown;
      limit?: unknown;
      createdAtMin?: unknown;
      createdAtMax?: unknown;
    };
    const resource =
      body.resource === 'orders' || body.resource === 'products' ? body.resource : 'both';
    const rawLimit = Number(body.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(250, Math.max(1, Math.round(rawLimit))) : 250;
    const pageInfo = typeof body.pageInfo === 'string' ? body.pageInfo.trim() : '';
    const createdAtMin = sanitizeIsoDateParam(body.createdAtMin);
    const createdAtMax = sanitizeIsoDateParam(body.createdAtMax);

    if (pageInfo && !SAFE_PAGE_INFO_REGEX.test(pageInfo)) {
      res.status(400).json({ error: 'Invalid Shopify pagination cursor.' });
      return;
    }

    const syncedAt = new Date().toISOString();
    const readAllOrders = hasReadAllOrdersScope(config.tokenScope);

    if (resource === 'orders') {
      const params = new URLSearchParams();
      params.set('limit', String(limit));
      if (pageInfo) {
        params.set('page_info', pageInfo);
      } else {
        params.set('status', 'any');
        if (createdAtMin) params.set('created_at_min', createdAtMin);
        if (createdAtMax) params.set('created_at_max', createdAtMax);
      }
      const path = `/orders.json?${params.toString()}`;
      const ordersRes = await shopifyRequest(config, path);
      if (!ordersRes.ok) {
        res
          .status(ordersRes.status >= 400 && ordersRes.status < 500 ? ordersRes.status : 502)
          .json({ live: false, error: ordersRes.error || 'Shopify orders sync failed.' });
        return;
      }
      const rawOrders = (ordersRes.data as { orders?: Record<string, unknown>[] })?.orders || [];
      const orders = rawOrders.map((o) => normalizeShopifyOrder(o));
      const nextPageInfo = ordersRes.nextPageInfo || null;
      res.json({
        live: true,
        resource: 'orders',
        storeDomain: config.storeDomain,
        syncedAt,
        ordersCount: orders.length,
        orders,
        nextPageInfo,
        hasMore: Boolean(nextPageInfo),
        hasReadAllOrdersScope: readAllOrders,
        message: `Fetched ${orders.length} orders from ${config.storeDomain}.`,
      });
      return;
    }

    if (resource === 'products') {
      const path = pageInfo
        ? `/products.json?limit=${limit}&page_info=${encodeURIComponent(pageInfo)}`
        : `/products.json?limit=${limit}`;
      const productsRes = await shopifyRequest(config, path);
      if (!productsRes.ok) {
        res
          .status(productsRes.status >= 400 && productsRes.status < 500 ? productsRes.status : 502)
          .json({ live: false, error: productsRes.error || 'Shopify products sync failed.' });
        return;
      }
      const rawProducts =
        (productsRes.data as { products?: Record<string, unknown>[] })?.products || [];
      const inventory = rawProducts.flatMap((p) => normalizeShopifyProductVariants(p));
      const nextPageInfo = productsRes.nextPageInfo || null;
      res.json({
        live: true,
        resource: 'products',
        storeDomain: config.storeDomain,
        syncedAt,
        productsCount: rawProducts.length,
        skusCount: inventory.length,
        inventory,
        nextPageInfo,
        hasMore: Boolean(nextPageInfo),
        message: `Fetched ${rawProducts.length} products (${inventory.length} SKUs) from ${config.storeDomain}.`,
      });
      return;
    }

    const [ordersRes, productsRes] = await Promise.all([
      shopifyRequest(config, `/orders.json?status=any&limit=${limit}`),
      shopifyRequest(config, `/products.json?limit=${limit}`),
    ]);

    if (!ordersRes.ok) {
      res
        .status(ordersRes.status >= 400 && ordersRes.status < 500 ? ordersRes.status : 502)
        .json({
          live: false,
          error: ordersRes.error || 'Shopify orders sync failed.',
        });
      return;
    }

    const rawOrders = (ordersRes.data as { orders?: Record<string, unknown>[] })?.orders || [];
    const rawProducts = productsRes.ok
      ? (productsRes.data as { products?: Record<string, unknown>[] })?.products || []
      : [];
    const orders = rawOrders.map((o) => normalizeShopifyOrder(o));
    const inventory = rawProducts.flatMap((p) => normalizeShopifyProductVariants(p));

    const message = productsRes.ok
      ? `Synced ${orders.length} orders and ${rawProducts.length} products (${inventory.length} SKUs) from ${config.storeDomain}.`
      : `Synced ${orders.length} orders from ${config.storeDomain} (products skipped: ${productsRes.error || 'missing read_products scope'}).`;

    res.json({
      live: true,
      resource: 'both',
      storeDomain: config.storeDomain,
      syncedAt,
      ordersCount: orders.length,
      productsCount: rawProducts.length,
      skusCount: inventory.length,
      orders,
      inventory,
      ordersNextPageInfo: ordersRes.nextPageInfo || null,
      ordersHasMore: Boolean(ordersRes.nextPageInfo),
      productsNextPageInfo: productsRes.ok ? productsRes.nextPageInfo || null : null,
      productsHasMore: productsRes.ok ? Boolean(productsRes.nextPageInfo) : false,
      message,
    });
  });

  app.patch('/api/shopify/orders/:orderId', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'orders:edit');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const payload = sanitizeOrderPatchBody(req.body, orderId);

    if (!config.hasToken) {
      res.json({
        live: false,
        updated: true,
        orderId,
        message: 'Order modification saved in workspace. Will push to Shopify once Admin API token is configured.',
      });
      return;
    }

    const result = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}.json`, {
      method: 'PUT',
      body: JSON.stringify({ order: payload }),
    });

    if (!result.ok) {
      res.status(502).json({ live: false, error: result.error || 'Shopify order update failed.' });
      return;
    }

    res.json({
      live: true,
      updated: true,
      orderId,
      message: 'Order updated in Shopify Admin API.',
    });
  });

  app.post('/api/shopify/orders/:orderId/cancel', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'orders:cancel');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const { reason, restock } = sanitizeCancelBody(req.body);

    if (!config.hasToken) {
      res.json({
        live: false,
        cancelled: true,
        orderId,
        reason,
        restock,
        message: 'Order cancellation recorded in workspace.',
      });
      return;
    }

    const result = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}/cancel.json`, {
      method: 'POST',
      body: JSON.stringify({
        reason,
        email: true,
        restock,
      }),
    });

    if (!result.ok) {
      res.status(502).json({ live: false, error: result.error || 'Shopify order cancellation failed.' });
      return;
    }

    res.json({
      live: true,
      cancelled: true,
      orderId,
      reason,
      restock,
      message: 'Order cancelled in Shopify Admin API.',
    });
  });

  app.post('/api/shopify/orders/:orderId/refund', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'orders:refund');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const refund = sanitizeRefundBody(req.body);
    if (refund.amountPhp <= 0) {
      res.status(400).json({ error: 'Refund amount must be greater than zero.' });
      return;
    }

    if (!config.hasToken) {
      res.json({
        live: false,
        refunded: true,
        orderId,
        amountPhp: refund.amountPhp,
        reason: refund.reason,
        restock: refund.restock,
        message: `Refund of ₱${refund.amountPhp.toLocaleString('en-PH')} recorded in workspace.`,
      });
      return;
    }

    const result = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}/refunds.json`, {
      method: 'POST',
      body: JSON.stringify({
        refund: {
          currency: 'PHP',
          notify: refund.notifyCustomer,
          note: refund.reason,
          shipping: { full_refund: false, amount: 0 },
          transactions: [
            {
              kind: 'refund',
              amount: refund.amountPhp.toFixed(2),
              currency: 'PHP',
            },
          ],
        },
      }),
    });

    if (!result.ok) {
      res.status(502).json({ live: false, error: result.error || 'Shopify refund request failed.' });
      return;
    }

    res.json({
      live: true,
      refunded: true,
      orderId,
      amountPhp: refund.amountPhp,
      reason: refund.reason,
      restock: refund.restock,
      message: `Refund of ₱${refund.amountPhp.toLocaleString('en-PH')} processed on Shopify.`,
    });
  });

  app.get('/api/shopify/orders/:orderId/events', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'workspace:read');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    if (!config.hasToken) {
      res.json({
        live: false,
        orderId,
        events: [],
        message: 'Connect Shopify Admin API to pull live order timeline events.',
      });
      return;
    }

    const result = await shopifyRequest(
      config,
      `/orders/${encodeURIComponent(orderId)}/events.json?limit=100`
    );
    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 500 ? result.status : 502).json({
        live: false,
        orderId,
        events: [],
        error: result.error || 'Unable to load Shopify order timeline events.',
      });
      return;
    }
    const rawEvents = (result.data as { events?: Record<string, unknown>[] })?.events || [];
    res.json({
      live: true,
      orderId,
      events: rawEvents.map((ev) => normalizeShopifyOrderEvent(ev)),
    });
  });

  app.post('/api/shopify/orders/:orderId/fulfill', async (req: Request, res: Response) => {
    const auth = await requireExpressAuth(req, res, 'orders:fulfill');
    if (!auth) return;
    const config = resolveExpressShopifyConfig();
    const orderId = String(req.params.orderId || '').trim();
    if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
      res.status(400).json({ error: 'Invalid order ID format.' });
      return;
    }

    const fulfillment = sanitizeFulfillmentBody(req.body);
    const hasTracking = Boolean(fulfillment.trackingNumber);
    const isPartialRequest = Boolean(fulfillment.lineItems && fulfillment.lineItems.length > 0);
    const requestedQtyTotal = isPartialRequest
      ? fulfillment.lineItems!.reduce((sum, li) => sum + li.quantity, 0)
      : 0;

    if (!config.hasToken) {
      res.json({
        live: false,
        fulfilled: true,
        fulfillmentStatus: isPartialRequest ? 'Partially fulfilled' : 'Fulfilled',
        orderId,
        ...fulfillment,
        message: isPartialRequest
          ? `Recorded partial fulfillment (${requestedQtyTotal} item(s)) in workspace.`
          : hasTracking
          ? `Fulfillment ${fulfillment.trackingNumber} recorded in workspace.`
          : 'Order marked as fulfilled in workspace.',
      });
      return;
    }

    const foRes = await shopifyRequest(
      config,
      `/orders/${encodeURIComponent(orderId)}/fulfillment_orders.json`
    );
    const fulfillmentOrders =
      (
        foRes.data as {
          fulfillment_orders?: Array<{
            id?: number;
            status?: string;
            line_items?: Array<{ id?: number; fulfillable_quantity?: number; sku?: string }>;
          }>;
        }
      )?.fulfillment_orders || [];
    const openFo = fulfillmentOrders.find((f) => f.status === 'open' || f.status === 'in_progress');

    if (!openFo?.id) {
      res.status(409).json({
        live: false,
        error: 'No open Shopify fulfillment order found for this order.',
      });
      return;
    }

    let foLineItems: Array<{ id: number; quantity: number }> | undefined;
    let resultStatus: 'Fulfilled' | 'Partially fulfilled' = 'Fulfilled';
    if (isPartialRequest && Array.isArray(openFo.line_items)) {
      const qtyBySku = new Map<string, number>();
      for (const item of fulfillment.lineItems!) {
        qtyBySku.set(item.sku.toLowerCase(), (qtyBySku.get(item.sku.toLowerCase()) || 0) + item.quantity);
      }
      const matched: Array<{ id: number; quantity: number }> = [];
      let remainingAfter = 0;
      for (const foItem of openFo.line_items) {
        const fulfillable = Math.max(0, Number(foItem.fulfillable_quantity || 0));
        if (!foItem.id || fulfillable <= 0) continue;
        const skuKey = String(foItem.sku || '').toLowerCase();
        const want = qtyBySku.get(skuKey) || 0;
        const take = Math.min(fulfillable, want);
        if (take > 0) {
          matched.push({ id: foItem.id, quantity: take });
          qtyBySku.set(skuKey, want - take);
        }
        remainingAfter += fulfillable - take;
      }
      if (matched.length > 0) {
        foLineItems = matched;
        if (remainingAfter > 0) resultStatus = 'Partially fulfilled';
      }
    }

    const fulfillmentPayload: Record<string, unknown> = {
      line_items_by_fulfillment_order: [
        foLineItems
          ? { fulfillment_order_id: openFo.id, fulfillment_order_line_items: foLineItems }
          : { fulfillment_order_id: openFo.id },
      ],
      notify_customer: fulfillment.notifyCustomer,
    };
    if (hasTracking) {
      fulfillmentPayload.tracking_info = {
        company: fulfillment.courier,
        number: fulfillment.trackingNumber,
        url: fulfillment.trackingUrl || undefined,
      };
    }

    const createRes = await shopifyRequest(config, '/fulfillments.json', {
      method: 'POST',
      body: JSON.stringify({ fulfillment: fulfillmentPayload }),
    });

    if (!createRes.ok) {
      res.status(502).json({ live: false, error: createRes.error || 'Failed to create Shopify fulfillment.' });
      return;
    }

    res.json({
      live: true,
      fulfilled: true,
      fulfillmentStatus: resultStatus,
      orderId,
      ...fulfillment,
      message:
        resultStatus === 'Partially fulfilled'
          ? `Partial fulfillment created on Shopify (${requestedQtyTotal} item(s)).`
          : hasTracking
          ? `Fulfillment created on Shopify with tracking ${fulfillment.trackingNumber}.`
          : 'Order marked as fulfilled on Shopify.',
    });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Uratex Ecomm Portal server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

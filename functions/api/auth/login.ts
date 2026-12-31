import {
  findUserByEmailD1,
  AuthEnv,
  createSessionD1,
  DEFAULT_ADMIN_SEED,
  ensureSeedAdminD1,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  readRbacConfigD1,
  toPublicUser,
  verifyPassword,
} from '../../_shared/auth';
import {
  checkLoginThrottleD1,
  clearLoginAttemptsD1,
  extractClientMeta,
  isIpBlockedD1,
  recordFailedLoginAttemptD1,
  recordSecurityEventSafe,
  recordSessionMetaD1,
} from '../../_shared/securityLog';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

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

export const onRequestPost = async (context: CfPagesContext<AuthEnv>) => {
  if (!context.env.DB) {
    return jsonResponse(
      { error: 'Cloudflare D1 binding (DB) is required for sign-in. Apply migrations/0003_auth_rbac.sql.' },
      503
    );
  }

  const meta = extractClientMeta(context.request);

  // Enforce IP blocklist stored in Cloudflare D1
  try {
    const blocked = await isIpBlockedD1(context.env.DB, meta.ip);
    if (blocked) {
      await recordSecurityEventSafe(context.env.DB, {
        traffic: {
          type: 'blocked_ip',
          ip: meta.ip,
          country: meta.country,
          city: meta.city,
          method: meta.method,
          path: meta.path,
          status: 403,
          actor: 'blocked',
          message: `Blocked sign-in attempt from ${meta.ip} (${blocked.reason}).`,
          userAgent: meta.userAgent,
          referer: meta.referer,
        },
        audit: {
          category: 'firewall',
          severity: 'warning',
          actor: meta.ip,
          ip: meta.ip,
          action: 'Blocked login attempt',
          detail: `Denied access from blocked IP ${meta.ip}: ${blocked.reason}`,
        },
      });
      return jsonResponse({ error: 'Access from this IP address has been blocked.' }, 403);
    }
  } catch {
    // Continue if blocklist lookup is temporarily unavailable
  }

  let body: { email?: unknown; password?: unknown } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) {
    return jsonResponse({ error: 'Please enter both your email address and password.' }, 400);
  }

  // Enforce brute-force lockout per IP + email
  try {
    const throttle = await checkLoginThrottleD1(context.env.DB, meta.ip, email);
    if (throttle.locked) {
      await recordSecurityEventSafe(context.env.DB, {
        traffic: {
          type: 'login_throttled',
          ip: meta.ip,
          country: meta.country,
          city: meta.city,
          method: meta.method,
          path: meta.path,
          status: 429,
          actor: email,
          message: `Temporarily locked sign-in for "${email}" after repeated failed attempts.`,
          userAgent: meta.userAgent,
          referer: meta.referer,
        },
        audit: {
          category: 'firewall',
          severity: 'warning',
          actor: email,
          ip: meta.ip,
          action: 'Login temporarily locked',
          detail: `Exceeded failed login threshold (${throttle.attempts} attempts). Retry in ${throttle.retryAfterSec}s.`,
        },
      });
      const mins = Math.max(1, Math.ceil(throttle.retryAfterSec / 60));
      return new Response(
        JSON.stringify({
          error: `Too many failed sign-in attempts. Please wait ${mins} minute${mins === 1 ? '' : 's'} and try again.`,
          retryAfterSec: throttle.retryAfterSec,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(throttle.retryAfterSec),
          },
        }
      );
    }
  } catch {
    // Non-blocking if throttle table read fails
  }

  try {
    await ensureSeedAdminD1(context.env);
    let user = await findUserByEmailD1(context.env.DB, email);

    // Optional ADMIN_PASSWORD secret overrides the initial admin account password.
    const envAdminEmail = normalizeEmail(context.env.ADMIN_EMAIL) || DEFAULT_ADMIN_SEED.email;
    const envAdminPassword =
      typeof context.env.ADMIN_PASSWORD === 'string' ? context.env.ADMIN_PASSWORD.trim() : '';

    let valid = false;
    if (envAdminPassword && email === envAdminEmail && timingSafeTextEqual(password, envAdminPassword)) {
      valid = true;
      if (!user) {
        const nowIso = new Date().toISOString();
        const freshHash = await hashPassword(envAdminPassword);
        await context.env.DB.prepare(
          `INSERT INTO users (
            id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
          ) VALUES (?, ?, ?, 'admin', ?, 1, 'env-override', ?, ?, ?)`
        )
          .bind(
            DEFAULT_ADMIN_SEED.id,
            envAdminEmail,
            DEFAULT_ADMIN_SEED.fullName,
            freshHash,
            nowIso,
            nowIso,
            nowIso
          )
          .run();
        user = await findUserByEmailD1(context.env.DB, email);
      }
    } else if (user) {
      valid = await verifyPassword(password, user.passwordHash);
    }

    if (!user || !valid) {
      let lockedNow = false;
      try {
        const nextThrottle = await recordFailedLoginAttemptD1(context.env.DB, meta.ip, email);
        lockedNow = nextThrottle.locked;
      } catch {
        // Non-blocking
      }
      await recordSecurityEventSafe(context.env.DB, {
        traffic: {
          type: lockedNow ? 'login_throttled' : 'login_failed',
          ip: meta.ip,
          country: meta.country,
          city: meta.city,
          method: meta.method,
          path: meta.path,
          status: lockedNow ? 429 : 401,
          actor: email,
          message: lockedNow
            ? `Account "${email}" locked after repeated failed sign-ins.`
            : `Attempted a failed login using "${email}".`,
          userAgent: meta.userAgent,
          referer: meta.referer,
        },
        audit: {
          category: 'auth',
          severity: lockedNow ? 'critical' : 'warning',
          actor: email,
          ip: meta.ip,
          action: lockedNow ? 'Account temporarily locked' : 'Failed login attempt',
          detail: lockedNow
            ? `Reached max failed attempts for ${email} from ${meta.ip}.`
            : `Invalid credentials submitted for ${email}.`,
        },
      });
      return jsonResponse(
        {
          error: lockedNow
            ? 'Too many failed sign-in attempts. Sign-in is temporarily locked for 15 minutes.'
            : 'Invalid email address or password.',
        },
        lockedNow ? 429 : 401
      );
    }
    if (!user.isActive) {
      await recordSecurityEventSafe(context.env.DB, {
        traffic: {
          type: 'login_blocked',
          ip: meta.ip,
          country: meta.country,
          city: meta.city,
          method: meta.method,
          path: meta.path,
          status: 403,
          actor: email,
          message: `Deactivated account "${email}" attempted to sign in.`,
          userAgent: meta.userAgent,
          referer: meta.referer,
        },
        audit: {
          category: 'auth',
          severity: 'warning',
          actor: email,
          ip: meta.ip,
          action: 'Blocked deactivated account login',
          detail: `Deactivated user ${email} attempted to sign in.`,
        },
      });
      return jsonResponse({ error: 'This account has been deactivated. Contact your administrator.' }, 403);
    }

    const nowIso = new Date().toISOString();
    await context.env.DB.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
      .bind(nowIso, nowIso, user.id)
      .run();

    try {
      await clearLoginAttemptsD1(context.env.DB, meta.ip, email);
    } catch {
      // Non-blocking
    }

    const session = await createSessionD1(context.env.DB, user.id);
    try {
      const tokenHash = await hashSessionToken(session.token);
      await recordSessionMetaD1(context.env.DB, tokenHash.slice(0, 16), meta);
    } catch {
      // Non-blocking
    }
    const updatedUser = { ...user, lastLoginAt: nowIso, updatedAt: nowIso };
    const rbacConfig = await readRbacConfigD1(context.env.DB);
    const publicUser = toPublicUser(updatedUser, rbacConfig);

    await recordSecurityEventSafe(context.env.DB, {
      traffic: {
        type: 'login_success',
        ip: meta.ip,
        country: meta.country,
        city: meta.city,
        method: meta.method,
        path: meta.path,
        status: 200,
        actor: publicUser.email,
        message: `Logged in successfully as "${publicUser.fullName}".`,
        userAgent: meta.userAgent,
        referer: meta.referer,
      },
      audit: {
        category: 'auth',
        severity: 'info',
        actor: publicUser.email,
        ip: meta.ip,
        action: 'Signed in',
        detail: `${publicUser.fullName} (${publicUser.roleName || publicUser.role}) signed in successfully.`,
      },
    });

    return jsonResponse({
      token: session.token,
      expiresAt: session.expiresAt,
      user: publicUser,
      permissions: publicUser.permissions,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Sign-in failed. Please try again.' },
      500
    );
  }
};

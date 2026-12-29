import {
  AuthEnv,
  createSessionD1,
  DEFAULT_ADMIN_SEED,
  ensureSeedAdminD1,
  findUserByEmailD1,
  hashPassword,
  normalizeEmail,
  readRbacConfigD1,
  toPublicUser,
  verifyPassword,
} from '../../_shared/auth';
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
      return jsonResponse({ error: 'Invalid email address or password.' }, 401);
    }
    if (!user.isActive) {
      return jsonResponse({ error: 'This account has been deactivated. Contact your administrator.' }, 403);
    }

    const nowIso = new Date().toISOString();
    await context.env.DB.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
      .bind(nowIso, nowIso, user.id)
      .run();

    const session = await createSessionD1(context.env.DB, user.id);
    const updatedUser = { ...user, lastLoginAt: nowIso, updatedAt: nowIso };
    const rbacConfig = await readRbacConfigD1(context.env.DB);
    const publicUser = toPublicUser(updatedUser, rbacConfig);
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

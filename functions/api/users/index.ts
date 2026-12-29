import {
  AuthEnv,
  findUserByEmailD1,
  generateUserId,
  hashPassword,
  listUsersD1,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
  normalizeRole,
  requireAuth,
  toPublicUser,
  validatePassword,
} from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'users:manage');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  try {
    const users = await listUsersD1(context.env.DB);
    return jsonResponse({ users });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to load user directory.' },
      500
    );
  }
};

export const onRequestPost = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'users:manage');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  let body: {
    email?: unknown;
    fullName?: unknown;
    role?: unknown;
    password?: unknown;
  } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const email = normalizeEmail(body.email);
  if (!email) {
    return jsonResponse({ error: 'Please provide a valid email address.' }, 400);
  }
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
  if (!fullName) {
    return jsonResponse({ error: 'Full name is required.' }, 400);
  }
  const role = normalizeRole(body.role);
  if (!role) {
    return jsonResponse({ error: 'Invalid role. Choose admin, manager, agent, or viewer.' }, 400);
  }
  const password = validatePassword(body.password);
  if (!password) {
    return jsonResponse(
      { error: `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters long.` },
      400
    );
  }

  try {
    const existing = await findUserByEmailD1(context.env.DB, email);
    if (existing) {
      return jsonResponse({ error: 'A user with this email address already exists.' }, 409);
    }

    const id = generateUserId();
    const passwordHash = await hashPassword(password);
    const nowIso = new Date().toISOString();

    await context.env.DB.prepare(
      `INSERT INTO users (
        id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)`
    )
      .bind(id, email, fullName, role, passwordHash, auth.user.email, nowIso, nowIso)
      .run();

    return jsonResponse(
      {
        user: toPublicUser({
          id,
          email,
          fullName,
          role,
          passwordHash,
          isActive: true,
          createdBy: auth.user.email,
          lastLoginAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        }),
        message: `Created ${role} account for ${fullName}.`,
      },
      201
    );
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to create user account.' },
      500
    );
  }
};

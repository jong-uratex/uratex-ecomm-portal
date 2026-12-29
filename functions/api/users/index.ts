import {
  AuthEnv,
  findUserByEmailD1,
  generateUserId,
  hashPassword,
  listUsersD1,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
  readRbacConfigD1,
  requireAuth,
  resolveRoleDefinition,
  saveRbacConfigD1,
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
    const rbacConfig = await readRbacConfigD1(context.env.DB);
    const users = await listUsersD1(context.env.DB, rbacConfig);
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
    roleId?: unknown;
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

  const password = validatePassword(body.password);
  if (!password) {
    return jsonResponse(
      { error: `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters long.` },
      400
    );
  }

  try {
    const rbacConfig = await readRbacConfigD1(context.env.DB);
    const requestedRoleKey =
      typeof body.roleId === 'string' && body.roleId.trim()
        ? body.roleId.trim()
        : typeof body.role === 'string'
          ? body.role.trim()
          : '';
    const resolvedRole = resolveRoleDefinition(requestedRoleKey, rbacConfig);
    if (!resolvedRole) {
      return jsonResponse({ error: 'Invalid role selected.' }, 400);
    }

    const existing = await findUserByEmailD1(context.env.DB, email);
    if (existing) {
      return jsonResponse({ error: 'A user with this email address already exists.' }, 409);
    }

    const id = generateUserId();
    const passwordHash = await hashPassword(password);
    const nowIso = new Date().toISOString();
    const baseRole = resolvedRole.baseRole;

    await context.env.DB.prepare(
      `INSERT INTO users (
        id, email, full_name, role, password_hash, is_active, created_by, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)`
    )
      .bind(id, email, fullName, baseRole, passwordHash, auth.user.email, nowIso, nowIso)
      .run();

    let activeConfig = rbacConfig;
    if (!resolvedRole.isSystem) {
      activeConfig = await saveRbacConfigD1(context.env.DB, {
        ...rbacConfig,
        userRoleOverrides: {
          ...rbacConfig.userRoleOverrides,
          [id]: resolvedRole.id,
        },
      });
    }

    return jsonResponse(
      {
        user: toPublicUser(
          {
            id,
            email,
            fullName,
            role: baseRole,
            passwordHash,
            isActive: true,
            createdBy: auth.user.email,
            lastLoginAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          activeConfig
        ),
        message: `Created ${resolvedRole.name} account for ${fullName}.`,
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

import {
  AuthEnv,
  countActiveAdminsD1,
  deleteUserSessionsD1,
  findUserByIdD1,
  hashPassword,
  MIN_PASSWORD_LENGTH,
  normalizeRole,
  requireAuth,
  toPublicUser,
  validatePassword,
} from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

const SAFE_USER_ID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;

export const onRequestPatch = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'users:manage');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  const userId = String(context.params.userId || '').trim();
  if (!SAFE_USER_ID_REGEX.test(userId)) {
    return jsonResponse({ error: 'Invalid user ID.' }, 400);
  }

  let body: {
    fullName?: unknown;
    role?: unknown;
    isActive?: unknown;
    password?: unknown;
  } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  try {
    const target = await findUserByIdD1(context.env.DB, userId);
    if (!target) {
      return jsonResponse({ error: 'User not found.' }, 404);
    }

    const nextFullName =
      typeof body.fullName === 'string' && body.fullName.trim()
        ? body.fullName.trim().slice(0, 120)
        : target.fullName;

    const nextRole =
      body.role !== undefined ? normalizeRole(body.role) : target.role;
    if (!nextRole) {
      return jsonResponse({ error: 'Invalid role specified.' }, 400);
    }

    const nextIsActive =
      typeof body.isActive === 'boolean' ? body.isActive : target.isActive;

    // Prevent admin self-demotion or self-deactivation
    if (target.id === auth.user.id && (nextRole !== 'admin' || !nextIsActive)) {
      return jsonResponse(
        { error: 'You cannot remove your own admin role or deactivate your own account.' },
        400
      );
    }

    // Prevent removing the last active administrator
    if (target.role === 'admin' && target.isActive && (nextRole !== 'admin' || !nextIsActive)) {
      const activeAdmins = await countActiveAdminsD1(context.env.DB);
      if (activeAdmins <= 1) {
        return jsonResponse(
          { error: 'At least one active administrator account is required.' },
          400
        );
      }
    }

    let nextPasswordHash = target.passwordHash;
    let passwordChanged = false;
    if (typeof body.password === 'string' && body.password.length > 0) {
      const validPass = validatePassword(body.password);
      if (!validPass) {
        return jsonResponse(
          { error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.` },
          400
        );
      }
      nextPasswordHash = await hashPassword(validPass);
      passwordChanged = true;
    }

    const nowIso = new Date().toISOString();
    await context.env.DB.prepare(
      `UPDATE users
       SET full_name = ?, role = ?, is_active = ?, password_hash = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(nextFullName, nextRole, nextIsActive ? 1 : 0, nextPasswordHash, nowIso, target.id)
      .run();

    // Revoke target's sessions if deactivated, role changed, or password reset (except current admin's own session if only resetting own name)
    if (!nextIsActive || passwordChanged || nextRole !== target.role) {
      await deleteUserSessionsD1(
        context.env.DB,
        target.id,
        target.id === auth.user.id ? auth.token : undefined
      );
    }

    return jsonResponse({
      user: toPublicUser({
        ...target,
        fullName: nextFullName,
        role: nextRole,
        isActive: nextIsActive,
        passwordHash: nextPasswordHash,
        updatedAt: nowIso,
      }),
      message: `Updated ${nextFullName}.`,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to update user.' },
      500
    );
  }
};

export const onRequestDelete = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'users:manage');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  const userId = String(context.params.userId || '').trim();
  if (!SAFE_USER_ID_REGEX.test(userId)) {
    return jsonResponse({ error: 'Invalid user ID.' }, 400);
  }

  if (userId === auth.user.id) {
    return jsonResponse({ error: 'You cannot delete your own account.' }, 400);
  }

  try {
    const target = await findUserByIdD1(context.env.DB, userId);
    if (!target) {
      return jsonResponse({ error: 'User not found.' }, 404);
    }

    if (target.role === 'admin' && target.isActive) {
      const activeAdmins = await countActiveAdminsD1(context.env.DB);
      if (activeAdmins <= 1) {
        return jsonResponse({ error: 'Cannot delete the last active administrator.' }, 400);
      }
    }

    await deleteUserSessionsD1(context.env.DB, target.id);
    await context.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(target.id).run();

    return jsonResponse({
      deleted: true,
      id: target.id,
      message: `Deleted account ${target.email}.`,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to delete user.' },
      500
    );
  }
};

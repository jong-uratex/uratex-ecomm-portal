import {
  AuthEnv,
  countActiveAdminsD1,
  deleteUserSessionsD1,
  findUserByIdD1,
  hashPassword,
  MIN_PASSWORD_LENGTH,
  readRbacConfigD1,
  requireAuth,
  resolveRoleDefinition,
  resolveUserAccess,
  saveRbacConfigD1,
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
    roleId?: unknown;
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

    const rbacConfig = await readRbacConfigD1(context.env.DB);
    const currentAccess = resolveUserAccess(target, rbacConfig);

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

    const nextResolvedRole = resolveRoleDefinition(requestedRoleKey, rbacConfig);
    if (!nextResolvedRole) {
      return jsonResponse({ error: 'Invalid role specified.' }, 400);
    }

    const nextBaseRole = nextResolvedRole.baseRole;
    const nextIsActive =
      typeof body.isActive === 'boolean' ? body.isActive : target.isActive;

    // Prevent admin self-demotion or self-deactivation
    if (target.id === auth.user.id && (nextResolvedRole.id !== 'admin' || !nextIsActive)) {
      return jsonResponse(
        { error: 'You cannot remove your own admin role or deactivate your own account.' },
        400
      );
    }

    // Prevent removing the last active administrator
    if (target.role === 'admin' && target.isActive && (nextBaseRole !== 'admin' || !nextIsActive)) {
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
      .bind(nextFullName, nextBaseRole, nextIsActive ? 1 : 0, nextPasswordHash, nowIso, target.id)
      .run();

    const nextOverrides = { ...rbacConfig.userRoleOverrides };
    let overridesChanged = false;
    if (nextResolvedRole.isSystem) {
      if (Object.prototype.hasOwnProperty.call(nextOverrides, target.id)) {
        delete nextOverrides[target.id];
        overridesChanged = true;
      }
    } else if (nextOverrides[target.id] !== nextResolvedRole.id) {
      nextOverrides[target.id] = nextResolvedRole.id;
      overridesChanged = true;
    }

    const activeConfig = overridesChanged
      ? await saveRbacConfigD1(context.env.DB, {
          ...rbacConfig,
          userRoleOverrides: nextOverrides,
        })
      : rbacConfig;

    const roleChanged = nextResolvedRole.id !== currentAccess.roleId || nextBaseRole !== target.role;

    // Revoke target's sessions if deactivated, role changed, or password reset
    if (!nextIsActive || passwordChanged || roleChanged) {
      await deleteUserSessionsD1(
        context.env.DB,
        target.id,
        target.id === auth.user.id ? auth.token : undefined
      );
    }

    return jsonResponse({
      user: toPublicUser(
        {
          ...target,
          fullName: nextFullName,
          role: nextBaseRole,
          isActive: nextIsActive,
          passwordHash: nextPasswordHash,
          updatedAt: nowIso,
        },
        activeConfig
      ),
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

    const rbacConfig = await readRbacConfigD1(context.env.DB);
    if (Object.prototype.hasOwnProperty.call(rbacConfig.userRoleOverrides, target.id)) {
      const nextOverrides = { ...rbacConfig.userRoleOverrides };
      delete nextOverrides[target.id];
      await saveRbacConfigD1(context.env.DB, {
        ...rbacConfig,
        userRoleOverrides: nextOverrides,
      });
    }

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

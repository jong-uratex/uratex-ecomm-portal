import {
  AuthEnv,
  enforceAdminLockedPermissions,
  listUsersD1,
  normalizeRole,
  RbacRoleDefinition,
  readRbacConfigD1,
  requireAuth,
  sanitizePermissions,
  sanitizeRoleId,
  saveRbacConfigD1,
  VALID_ROLES,
} from '../../_shared/auth';
import { extractClientMeta, recordSecurityEventSafe } from '../../_shared/securityLog';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

const MAX_CUSTOM_ROLES = 20;

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context);
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  try {
    const config = await readRbacConfigD1(context.env.DB);
    return jsonResponse({ config });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to load RBAC configuration.' },
      500
    );
  }
};

export const onRequestPut = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'roles:manage');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  let body: { roles?: unknown } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  if (!Array.isArray(body.roles) || body.roles.length === 0) {
    return jsonResponse({ error: 'At least one role definition is required.' }, 400);
  }

  try {
    const existingConfig = await readRbacConfigD1(context.env.DB);
    const existingById = new Map(existingConfig.roles.map((r) => [r.id, r]));
    const nextRoles: RbacRoleDefinition[] = [];
    const seenIds = new Set<string>();
    let customCount = 0;

    for (const candidate of body.roles) {
      if (!candidate || typeof candidate !== 'object') {
        return jsonResponse({ error: 'Invalid role entry in payload.' }, 400);
      }
      const r = candidate as Record<string, unknown>;
      const id = sanitizeRoleId(r.id);
      if (!id) {
        return jsonResponse(
          { error: 'Role IDs must be 2–48 lowercase letters, numbers, hyphens, or underscores.' },
          400
        );
      }
      if (seenIds.has(id)) {
        return jsonResponse({ error: `Duplicate role ID "${id}".` }, 400);
      }
      seenIds.add(id);

      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
      if (!name) {
        return jsonResponse({ error: `Role "${id}" must have a display name.` }, 400);
      }
      const description = typeof r.description === 'string' ? r.description.trim().slice(0, 220) : '';
      const isSystem = VALID_ROLES.has(id as 'admin' | 'manager' | 'agent' | 'viewer');

      if (!isSystem) {
        customCount += 1;
        if (customCount > MAX_CUSTOM_ROLES) {
          return jsonResponse({ error: `Maximum of ${MAX_CUSTOM_ROLES} custom roles reached.` }, 400);
        }
      }

      const baseRole = isSystem
        ? (id as 'admin' | 'manager' | 'agent' | 'viewer')
        : normalizeRole(r.baseRole) || existingById.get(id)?.baseRole || 'viewer';
      const permissions = enforceAdminLockedPermissions(id, sanitizePermissions(r.permissions));

      nextRoles.push({
        id,
        name,
        description,
        isSystem,
        baseRole,
        permissions,
      });
    }

    // Ensure all 4 system roles remain present
    for (const sysId of ['admin', 'manager', 'agent', 'viewer'] as const) {
      if (!seenIds.has(sysId)) {
        const existingSys = existingById.get(sysId);
        if (existingSys) {
          nextRoles.push(existingSys);
          seenIds.add(sysId);
        }
      }
    }

    // Block deleting a custom role that is still assigned to any user
    const users = await listUsersD1(context.env.DB, existingConfig);
    const assignedRoleCounts = new Map<string, number>();
    for (const u of users) {
      if (u.roleId && !VALID_ROLES.has(u.roleId as 'admin' | 'manager' | 'agent' | 'viewer')) {
        assignedRoleCounts.set(u.roleId, (assignedRoleCounts.get(u.roleId) || 0) + 1);
      }
    }
    for (const [assignedId, count] of assignedRoleCounts.entries()) {
      if (!seenIds.has(assignedId)) {
        const removed = existingById.get(assignedId);
        return jsonResponse(
          {
            error: `Cannot delete role "${removed?.name || assignedId}" while ${count} user(s) are assigned to it.`,
          },
          409
        );
      }
    }

    // Prune orphaned overrides whose role was deleted safely
    const nextOverrides: Record<string, string> = {};
    for (const [userId, overrideRoleId] of Object.entries(existingConfig.userRoleOverrides)) {
      if (seenIds.has(overrideRoleId) && !VALID_ROLES.has(overrideRoleId as 'admin' | 'manager' | 'agent' | 'viewer')) {
        nextOverrides[userId] = overrideRoleId;
      }
    }

    const saved = await saveRbacConfigD1(context.env.DB, {
      roles: nextRoles,
      userRoleOverrides: nextOverrides,
      updatedAt: new Date().toISOString(),
    });

    const meta = extractClientMeta(context.request);
    await recordSecurityEventSafe(context.env.DB, {
      audit: {
        category: 'rbac',
        severity: 'warning',
        actor: auth.user.email,
        ip: meta.ip,
        action: 'Updated RBAC matrix',
        detail: `Saved ${saved.roles.length} role definition(s) (${saved.roles.map((r) => r.name).join(', ')}).`,
      },
    });

    return jsonResponse({
      config: saved,
      message: 'RBAC roles and permissions saved.',
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to save RBAC configuration.' },
      500
    );
  }
};

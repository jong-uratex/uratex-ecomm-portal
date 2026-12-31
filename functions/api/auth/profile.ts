import {
  AuthEnv,
  findUserByEmailD1,
  normalizeEmail,
  readRbacConfigD1,
  requireAuth,
  toPublicUser,
} from '../../_shared/auth';
import { extractClientMeta, recordSecurityEventSafe } from '../../_shared/securityLog';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestPatch = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context);
  if (!auth.ok) return auth.response;

  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  let body: { fullName?: unknown; email?: unknown } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const nextFullName =
    typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : auth.user.fullName;
  const nextEmail =
    typeof body.email === 'string' && body.email.trim()
      ? normalizeEmail(body.email)
      : auth.user.email;

  if (nextFullName.length < 2) {
    return jsonResponse({ error: 'Full name must be at least 2 characters.' }, 400);
  }
  if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
  }

  try {
    if (nextEmail !== auth.user.email) {
      const existing = await findUserByEmailD1(context.env.DB, nextEmail);
      if (existing && existing.id !== auth.user.id) {
        return jsonResponse({ error: 'Another account already uses that email address.' }, 409);
      }
    }

    const nowIso = new Date().toISOString();
    await context.env.DB.prepare(
      'UPDATE users SET full_name = ?, email = ?, updated_at = ? WHERE id = ?'
    )
      .bind(nextFullName, nextEmail, nowIso, auth.user.id)
      .run();

    const updatedRow = await findUserByEmailD1(context.env.DB, nextEmail);
    const rbacConfig = await readRbacConfigD1(context.env.DB);
    const publicUser = updatedRow
      ? toPublicUser(updatedRow, rbacConfig)
      : { ...auth.user, fullName: nextFullName, email: nextEmail, updatedAt: nowIso };

    const meta = extractClientMeta(context.request);
    await recordSecurityEventSafe(context.env.DB, {
      audit: {
        category: 'auth',
        severity: 'info',
        actor: nextEmail,
        ip: meta.ip,
        action: 'Updated own profile details',
        detail: `Changed profile (${auth.user.fullName} <${auth.user.email}> → ${nextFullName} <${nextEmail}>).`,
      },
    });

    return jsonResponse({
      updated: true,
      user: publicUser,
      message: 'Your account details have been updated.',
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unable to update your account details.' },
      500
    );
  }
};

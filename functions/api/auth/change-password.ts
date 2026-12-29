import {
  AuthEnv,
  deleteUserSessionsD1,
  findUserByIdD1,
  hashPassword,
  MIN_PASSWORD_LENGTH,
  requireAuth,
  validatePassword,
  verifyPassword,
} from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context);
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is required.' }, 503);
  }

  let body: { currentPassword?: unknown; newPassword?: unknown } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = validatePassword(body.newPassword);
  if (!currentPassword) {
    return jsonResponse({ error: 'Current password is required.' }, 400);
  }
  if (!newPassword) {
    return jsonResponse(
      { error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.` },
      400
    );
  }

  try {
    const user = await findUserByIdD1(context.env.DB, auth.user.id);
    if (!user) {
      return jsonResponse({ error: 'Account not found.' }, 404);
    }
    const ok = await verifyPassword(currentPassword, user.passwordHash);
    if (!ok) {
      return jsonResponse({ error: 'Current password is incorrect.' }, 401);
    }

    const newHash = await hashPassword(newPassword);
    const nowIso = new Date().toISOString();
    await context.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .bind(newHash, nowIso, user.id)
      .run();

    // Revoke other active sessions for this user while keeping the current session alive.
    await deleteUserSessionsD1(context.env.DB, user.id, auth.token);

    return jsonResponse({ updated: true, message: 'Your password has been updated.' });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unable to update password.' },
      500
    );
  }
};

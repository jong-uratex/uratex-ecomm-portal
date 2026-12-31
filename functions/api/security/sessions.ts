import { AuthEnv, hashSessionToken, requireAuth } from '../../_shared/auth';
import {
  extractClientMeta,
  isValidSessionId,
  listActiveSessionsD1,
  revokeOtherUserSessionsD1,
  revokeSessionByPrefixD1,
} from '../../_shared/securityLog';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'users:manage');
  if (!auth.ok) return auth.response;

  if (!context.env.DB) {
    return jsonResponse({ d1Bound: false, sessions: [] });
  }

  try {
    const tokenHash = await hashSessionToken(auth.token);
    const currentPrefix = tokenHash.slice(0, 16);
    const sessions = await listActiveSessionsD1(context.env.DB, currentPrefix);
    return jsonResponse({ d1Bound: true, sessions });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unable to load active sessions.' },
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

  let body: { action?: unknown; sessionId?: unknown; userId?: unknown } = {};
  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const meta = extractClientMeta(context.request);
  const action = typeof body.action === 'string' ? body.action : '';

  try {
    const currentHash = await hashSessionToken(auth.token);
    const currentPrefix = currentHash.slice(0, 16);

    if (action === 'revoke_session') {
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim().toLowerCase() : '';
      if (!isValidSessionId(sessionId)) {
        return jsonResponse({ error: 'Invalid session ID.' }, 400);
      }
      await revokeSessionByPrefixD1(context.env.DB, sessionId, auth.user.email, meta.ip);
      const sessions = await listActiveSessionsD1(context.env.DB, currentPrefix);
      return jsonResponse({ ok: true, sessions });
    }

    if (action === 'revoke_user_sessions') {
      const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
      if (!userId) {
        return jsonResponse({ error: 'Missing user ID.' }, 400);
      }
      const keepPrefix = userId === auth.user.id ? currentPrefix : null;
      await revokeOtherUserSessionsD1(context.env.DB, userId, keepPrefix, auth.user.email, meta.ip);
      const sessions = await listActiveSessionsD1(context.env.DB, currentPrefix);
      return jsonResponse({ ok: true, sessions });
    }

    return jsonResponse({ error: 'Unsupported session action.' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unable to revoke session.' },
      500
    );
  }
};

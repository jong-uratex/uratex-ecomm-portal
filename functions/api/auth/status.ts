import { AuthEnv, ensureSeedAdminD1 } from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  if (!context.env.DB) {
    return jsonResponse({
      d1Bound: false,
      hasUsers: false,
      needsSetup: false,
      message: 'Cloudflare D1 binding (DB) is required for user authentication.',
    });
  }

  try {
    await ensureSeedAdminD1(context.env);
    const row = await context.env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first<{ cnt: number }>();
    const count = Number(row?.cnt || 0);
    return jsonResponse({
      d1Bound: true,
      hasUsers: count > 0,
      needsSetup: count === 0,
    });
  } catch (err) {
    return jsonResponse(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to check auth status. Apply migrations/0003_auth_rbac.sql.',
      },
      500
    );
  }
};

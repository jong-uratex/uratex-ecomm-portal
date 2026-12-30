import { requireAuth } from '../../../_shared/auth';
import {
  buildPublicRefreshTokenFields,
  readRefreshTokenRecordD1,
  verifyStoredRefreshToken,
} from '../../../_shared/refreshToken';
import { extractClientMeta, recordSecurityEventSafe } from '../../../_shared/securityLog';
import {
  buildPublicCredentialsStatus,
  CfPagesContext,
  jsonResponse,
  renewStoredShopifyToken,
} from '../../../_shared/shopify';

function timingSafeEqualText(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export const onRequestPost = async (context: CfPagesContext) => {
  const meta = extractClientMeta(context.request);
  const cronSecret = (context.env.TOKEN_RENEW_CRON_SECRET || '').trim();
  const authHeader = context.request.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  let actor = 'scheduled-cron';
  let authorizedByToken = false;

  if (cronSecret && bearerToken && timingSafeEqualText(bearerToken, cronSecret)) {
    authorizedByToken = true;
    actor = 'cron:11pm-manila';
  } else if (bearerToken && context.env.DB) {
    const storedRefresh = await readRefreshTokenRecordD1(context.env.DB);
    if (await verifyStoredRefreshToken(bearerToken, storedRefresh)) {
      authorizedByToken = true;
      actor = 'refresh_token:11pm-manila';
    }
  }

  if (!authorizedByToken) {
    const auth = await requireAuth(context, 'shopify:credentials');
    if (!auth.ok) return auth.response;
    actor = auth.user.email;
  }

  const result = await renewStoredShopifyToken(context.env);
  if (!result.ok) {
    await recordSecurityEventSafe(context.env.DB, {
      audit: {
        category: 'shopify',
        severity: 'critical',
        actor,
        ip: meta.ip,
        action: 'Shopify token auto-renewal failed',
        detail: result.error,
      },
    });
    return jsonResponse({ error: result.error }, result.status);
  }

  const refreshRecord = context.env.DB
    ? await readRefreshTokenRecordD1(context.env.DB)
    : null;
  const refreshFields = buildPublicRefreshTokenFields(refreshRecord);
  const encryptionEnabled = Boolean((context.env.TOKEN_ENCRYPTION_KEY || '').trim());
  const status = {
    ...buildPublicCredentialsStatus(result.creds, {
      d1Bound: true,
      encryptionEnabled,
      source: 'd1',
      message: authorizedByToken
        ? 'Shopify access token automatically renewed via daily 11:00 PM Manila schedule.'
        : 'Shopify access token renewed and saved to Cloudflare D1.',
    }),
    ...refreshFields,
  };

  await recordSecurityEventSafe(context.env.DB, {
    traffic: {
      type: 'admin_action',
      ip: meta.ip,
      country: meta.country,
      city: meta.city,
      method: meta.method,
      path: meta.path,
      status: 200,
      actor,
      message: `Renewed Shopify access token (${status.tokenPrefix}••••${status.tokenLast4}) via ${result.grantUsed}.`,
      userAgent: meta.userAgent,
      referer: meta.referer,
    },
    audit: {
      category: 'shopify',
      severity: 'info',
      actor,
      ip: meta.ip,
      action: authorizedByToken
        ? 'Auto-renewed Shopify token (11 PM Manila)'
        : 'Renewed Shopify token manually',
      detail: `Stored ${status.tokenPrefix}••••${status.tokenLast4} via ${result.grantUsed}, expires ${status.tokenExpiresAt || 'n/a'}.`,
    },
  });

  return jsonResponse({
    renewed: true,
    grantUsed: result.grantUsed,
    schedule: 'Daily at 11:00 PM Manila Time (15:00 UTC)',
    renewedAt: result.renewedAt,
    ...status,
  });
};

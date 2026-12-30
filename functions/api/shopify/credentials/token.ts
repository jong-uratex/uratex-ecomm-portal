import { requireAuth } from '../../../_shared/auth';
import {
  buildPublicRefreshTokenFields,
  issueAndSaveRefreshTokenD1,
} from '../../../_shared/refreshToken';
import { extractClientMeta, recordSecurityEventSafe } from '../../../_shared/securityLog';
import {
  buildPublicCredentialsStatus,
  CfPagesContext,
  jsonResponse,
  normalizeStoreDomain,
  readCredentialsFromD1,
  requestShopifyClientCredentialsToken,
  SAFE_API_VERSION_REGEX,
  saveCredentialsToD1,
  StoredShopifyCredentials,
} from '../../../_shared/shopify';

const DEFAULT_API_VERSION = '2025-01';

export const onRequestPost = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'shopify:credentials');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse(
      {
        error:
          'Cloudflare D1 binding (DB) is required to store generated tokens. Bind DB and run migrations/0002_shopify_credentials.sql.',
      },
      503
    );
  }

  let stored: StoredShopifyCredentials | null = null;
  try {
    stored = await readCredentialsFromD1(context.env);
  } catch (err) {
    return jsonResponse(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to read stored credentials from Cloudflare D1.',
      },
      500
    );
  }

  const storeUrl =
    stored?.storeUrl ||
    normalizeStoreDomain(context.env.SHOPIFY_STORE_DOMAIN || '') ||
    '';
  const clientId = (stored?.clientId || context.env.SHOPIFY_CLIENT_ID || '').trim();
  const clientSecret = (stored?.clientSecret || context.env.SHOPIFY_CLIENT_SECRET || '').trim();
  const apiVersion =
    stored?.apiVersion ||
    (SAFE_API_VERSION_REGEX.test((context.env.SHOPIFY_API_VERSION || '').trim())
      ? (context.env.SHOPIFY_API_VERSION || '').trim()
      : DEFAULT_API_VERSION);

  if (!storeUrl || !clientId || !clientSecret) {
    return jsonResponse(
      {
        error:
          'No complete credentials found in the database. Save store_url, client_id, and client_secret first before generating a token.',
      },
      400
    );
  }

  const tokenResult = await requestShopifyClientCredentialsToken({
    storeUrl,
    clientId,
    clientSecret,
  });

  if (!tokenResult.ok) {
    return jsonResponse({ error: tokenResult.error }, tokenResult.status);
  }

  const nowIso = new Date().toISOString();
  const updated: StoredShopifyCredentials = {
    storeUrl,
    apiVersion,
    clientId,
    clientSecret,
    accessToken: tokenResult.accessToken,
    tokenScope: tokenResult.scope,
    tokenExpiresIn: tokenResult.expiresIn,
    tokenExpiresAt: tokenResult.expiresAt,
    tokenGeneratedAt: nowIso,
    updatedAt: nowIso,
  };

  let refreshRecord = null;
  try {
    await saveCredentialsToD1(context.env, updated);
    refreshRecord = await issueAndSaveRefreshTokenD1(context.env, {
      shopifyRefreshToken: tokenResult.refreshToken,
      nowIso,
    });
  } catch (err) {
    return jsonResponse(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Token was generated, but saving it to Cloudflare D1 failed.',
      },
      500
    );
  }

  const refreshFields = buildPublicRefreshTokenFields(refreshRecord);
  const encryptionEnabled = Boolean((context.env.TOKEN_ENCRYPTION_KEY || '').trim());
  const status = {
    ...buildPublicCredentialsStatus(updated, {
      d1Bound: true,
      encryptionEnabled,
      source: 'd1',
      message: tokenResult.refreshToken
        ? 'Generated access token and saved Shopify refresh token to Cloudflare D1.'
        : 'Generated access token and saved a daily 11:00 PM Manila refresh token record to Cloudflare D1.',
    }),
    ...refreshFields,
  };

  const meta = extractClientMeta(context.request);
  await recordSecurityEventSafe(context.env.DB, {
    audit: {
      category: 'shopify',
      severity: 'info',
      actor: auth.user.email,
      ip: meta.ip,
      action: 'Generated Shopify access & refresh token',
      detail: `Access ${status.tokenPrefix}••••${status.tokenLast4} · Refresh ${refreshFields.refreshTokenPrefix}••••${refreshFields.refreshTokenLast4} (${refreshFields.refreshTokenSource}).`,
    },
  });

  return jsonResponse(status);
};

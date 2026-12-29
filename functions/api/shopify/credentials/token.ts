import { requireAuth } from '../../../_shared/auth';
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

  try {
    await saveCredentialsToD1(context.env, updated);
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

  const encryptionEnabled = Boolean((context.env.TOKEN_ENCRYPTION_KEY || '').trim());
  return jsonResponse(
    buildPublicCredentialsStatus(updated, {
      d1Bound: true,
      encryptionEnabled,
      source: 'd1',
      message: encryptionEnabled
        ? `Generated new Shopify access token and stored it encrypted in Cloudflare D1.`
        : `Generated new Shopify access token and stored it in Cloudflare D1.`,
    })
  );
};

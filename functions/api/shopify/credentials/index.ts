import { requireAuth } from '../../../_shared/auth';
import {
  buildPublicRefreshTokenFields,
  clearRefreshTokenRecordD1,
  readRefreshTokenRecordD1,
} from '../../../_shared/refreshToken';
import {
  buildPublicCredentialsStatus,
  CfPagesContext,
  CREDENTIALS_ROW_ID,
  jsonResponse,
  normalizeStoreDomain,
  readCredentialsFromD1,
  SAFE_API_VERSION_REGEX,
  saveCredentialsToD1,
  StoredShopifyCredentials,
} from '../../../_shared/shopify';

const DEFAULT_STORE_URL = 'uratex-philippines.myshopify.com';
const DEFAULT_API_VERSION = '2025-01';

export const onRequestGet = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'shopify:credentials');
  if (!auth.ok) return auth.response;
  const encryptionEnabled = Boolean((context.env.TOKEN_ENCRYPTION_KEY || '').trim());
  const envStoreUrl = normalizeStoreDomain(context.env.SHOPIFY_STORE_DOMAIN || '') || DEFAULT_STORE_URL;
  const envApiVersion = SAFE_API_VERSION_REGEX.test((context.env.SHOPIFY_API_VERSION || '').trim())
    ? (context.env.SHOPIFY_API_VERSION || '').trim()
    : DEFAULT_API_VERSION;

  if (context.env.DB) {
    try {
      const dbCreds = await readCredentialsFromD1(context.env);
      if (dbCreds) {
        const refreshRecord = await readRefreshTokenRecordD1(context.env.DB);
        return jsonResponse({
          ...buildPublicCredentialsStatus(dbCreds, {
            d1Bound: true,
            encryptionEnabled,
            source: 'd1',
          }),
          ...buildPublicRefreshTokenFields(refreshRecord),
        });
      }
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Unable to read shopify_credentials from Cloudflare D1. Ensure migration 0002_shopify_credentials.sql has been applied.',
        },
        500
      );
    }
  }

  const envCreds: StoredShopifyCredentials = {
    storeUrl: envStoreUrl,
    apiVersion: envApiVersion,
    clientId: (context.env.SHOPIFY_CLIENT_ID || '').trim(),
    clientSecret: (context.env.SHOPIFY_CLIENT_SECRET || '').trim(),
    accessToken: (context.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim(),
    tokenScope: '',
    tokenExpiresIn: null,
    tokenExpiresAt: null,
    tokenGeneratedAt: null,
    updatedAt: null,
  };

  const hasAnyEnv = Boolean(envCreds.clientId || envCreds.clientSecret || envCreds.accessToken);
  return jsonResponse(
    buildPublicCredentialsStatus(envCreds, {
      d1Bound: Boolean(context.env.DB),
      encryptionEnabled,
      source: hasAnyEnv ? 'env' : 'none',
    })
  );
};

export const onRequestPut = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'shopify:credentials');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse(
      {
        error:
          'Cloudflare D1 binding (DB) is required to persist credentials on Cloudflare Pages. Apply migrations/0002_shopify_credentials.sql and bind DB.',
      },
      503
    );
  }

  let body: {
    storeUrl?: unknown;
    clientId?: unknown;
    clientSecret?: unknown;
    apiVersion?: unknown;
  } = {};

  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const storeUrl = normalizeStoreDomain(typeof body.storeUrl === 'string' ? body.storeUrl : '');
  if (!storeUrl) {
    return jsonResponse(
      { error: 'Please provide a valid Shopify store URL (for example: uratex-philippines.myshopify.com).' },
      400
    );
  }

  const clientId = typeof body.clientId === 'string' ? body.clientId.trim().slice(0, 200) : '';
  if (!clientId) {
    return jsonResponse({ error: 'Client ID is required.' }, 400);
  }

  const rawApiVersion = typeof body.apiVersion === 'string' ? body.apiVersion.trim() : DEFAULT_API_VERSION;
  const apiVersion = SAFE_API_VERSION_REGEX.test(rawApiVersion) ? rawApiVersion : DEFAULT_API_VERSION;

  const incomingSecret =
    typeof body.clientSecret === 'string' ? body.clientSecret.trim().slice(0, 300) : '';

  try {
    const existing = await readCredentialsFromD1(context.env);
    const clientSecret = incomingSecret || existing?.clientSecret || (context.env.SHOPIFY_CLIENT_SECRET || '').trim();
    if (!clientSecret) {
      return jsonResponse({ error: 'Client secret is required when saving credentials for the first time.' }, 400);
    }

    const credentialsChanged =
      existing &&
      (existing.storeUrl !== storeUrl ||
        existing.clientId !== clientId ||
        (incomingSecret.length > 0 && incomingSecret !== existing.clientSecret));

    const updated: StoredShopifyCredentials = {
      storeUrl,
      apiVersion,
      clientId,
      clientSecret,
      // Clear stale token if store/client credentials changed
      accessToken: credentialsChanged ? '' : existing?.accessToken || '',
      tokenScope: credentialsChanged ? '' : existing?.tokenScope || '',
      tokenExpiresIn: credentialsChanged ? null : existing?.tokenExpiresIn ?? null,
      tokenExpiresAt: credentialsChanged ? null : existing?.tokenExpiresAt || null,
      tokenGeneratedAt: credentialsChanged ? null : existing?.tokenGeneratedAt || null,
      updatedAt: new Date().toISOString(),
    };

    await saveCredentialsToD1(context.env, updated);

    const encryptionEnabled = Boolean((context.env.TOKEN_ENCRYPTION_KEY || '').trim());
    return jsonResponse(
      buildPublicCredentialsStatus(updated, {
        d1Bound: true,
        encryptionEnabled,
        source: 'd1',
        message: encryptionEnabled
          ? 'Shopify credentials saved and encrypted in Cloudflare D1.'
          : 'Shopify credentials saved in Cloudflare D1. Set TOKEN_ENCRYPTION_KEY in Cloudflare Secrets to encrypt secrets at rest.',
      })
    );
  } catch (err) {
    return jsonResponse(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Failed to save Shopify credentials to Cloudflare D1.',
      },
      500
    );
  }
};

export const onRequestDelete = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'shopify:credentials');
  if (!auth.ok) return auth.response;
  if (!context.env.DB) {
    return jsonResponse({ error: 'Cloudflare D1 binding (DB) is not configured.' }, 503);
  }

  try {
    await context.env.DB.prepare('DELETE FROM shopify_credentials WHERE id = ?')
      .bind(CREDENTIALS_ROW_ID)
      .run();
    await clearRefreshTokenRecordD1(context.env.DB);

    const envStoreUrl = normalizeStoreDomain(context.env.SHOPIFY_STORE_DOMAIN || '') || DEFAULT_STORE_URL;
    const envApiVersion = SAFE_API_VERSION_REGEX.test((context.env.SHOPIFY_API_VERSION || '').trim())
      ? (context.env.SHOPIFY_API_VERSION || '').trim()
      : DEFAULT_API_VERSION;
    return jsonResponse(
      buildPublicCredentialsStatus(
        {
          storeUrl: envStoreUrl,
          apiVersion: envApiVersion,
          clientId: '',
          clientSecret: '',
          accessToken: '',
          tokenScope: '',
          tokenExpiresIn: null,
          tokenExpiresAt: null,
          tokenGeneratedAt: null,
          updatedAt: null,
        },
        {
          d1Bound: true,
          encryptionEnabled: Boolean((context.env.TOKEN_ENCRYPTION_KEY || '').trim()),
          source: 'none',
          message: 'Stored Shopify credentials and token cleared from Cloudflare D1.',
        }
      )
    );
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to clear credentials from D1.' },
      500
    );
  }
};

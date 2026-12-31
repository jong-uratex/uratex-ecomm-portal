import {
  decryptStoredShopifyRefreshToken,
  readRefreshTokenRecordD1,
  recordRefreshCompletedD1,
  requestShopifyRefreshTokenGrant,
} from './refreshToken';
import { shouldAutoRenewShopifyToken } from './tokenSchedule';

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ success: boolean }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch?(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

export interface ShopifyEnv {
  SHOPIFY_STORE_DOMAIN?: string;
  SHOPIFY_CLIENT_ID?: string;
  SHOPIFY_CLIENT_SECRET?: string;
  SHOPIFY_ADMIN_ACCESS_TOKEN?: string;
  SHOPIFY_API_VERSION?: string;
  SHOPIFY_WEBHOOK_SECRET?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  TOKEN_RENEW_CRON_SECRET?: string;
  DB?: D1Database;
}

export interface StoredShopifyCredentials {
  storeUrl: string;
  apiVersion: string;
  clientId: string;
  clientSecret: string;
  accessToken: string;
  tokenScope: string;
  tokenExpiresIn: number | null;
  tokenExpiresAt: string | null;
  tokenGeneratedAt: string | null;
  updatedAt: string | null;
}

export interface PublicShopifyCredentialsStatus {
  d1Bound: boolean;
  encryptionEnabled: boolean;
  source: 'd1' | 'env' | 'memory' | 'none';
  storeUrl: string;
  apiVersion: string;
  clientId: string;
  hasClientSecret: boolean;
  clientSecretLast4: string;
  hasAccessToken: boolean;
  tokenPrefix: string;
  tokenLast4: string;
  tokenScope: string;
  tokenExpiresIn: number | null;
  tokenExpiresAt: string | null;
  tokenGeneratedAt: string | null;
  updatedAt: string | null;
  message?: string;
}

export interface CfPagesContext<E = ShopifyEnv> {
  request: Request;
  env: E;
  params: Record<string, string | string[] | undefined>;
}

export interface ShopifyConfig {
  storeDomain: string;
  apiVersion: string;
  hasToken: boolean;
  accessToken: string;
  webhookSecret: string;
  tokenScope?: string;
}

export function hasReadAllOrdersScope(scope?: string | null): boolean | null {
  const clean = typeof scope === 'string' ? scope.trim() : '';
  if (!clean) return null;
  return clean
    .split(/[\s,]+/)
    .some((s) => s.toLowerCase() === 'read_all_orders');
}

export function sanitizeIsoDateParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/.test(trimmed)) {
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

const DEFAULT_STORE_DOMAIN = 'uratex-philippines.myshopify.com';
const ALLOWED_DOMAIN_SUFFIX = '.myshopify.com';
const DEFAULT_API_VERSION = '2025-01';

export const SAFE_API_VERSION_REGEX = /^\d{4}-\d{2}$/;
export const SAFE_ORDER_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
export const SAFE_SKU_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;
export const SAFE_HOST_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/;
export const SAFE_PAGE_INFO_REGEX = /^[a-zA-Z0-9._+/=-]{1,512}$/;

export function extractNextPageInfo(linkHeader: string | null | undefined): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(',');
  for (const part of parts) {
    if (!/;\s*rel=["']?next["']?(?:\s*;|\s*$)/i.test(part)) continue;
    const match = part.match(/<([^>]+)>/);
    if (!match?.[1]) continue;
    try {
      const parsed = new URL(match[1].trim());
      if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith(ALLOWED_DOMAIN_SUFFIX)) {
        continue;
      }
      const pageInfo = (parsed.searchParams.get('page_info') || '').trim();
      if (pageInfo && SAFE_PAGE_INFO_REGEX.test(pageInfo)) {
        return pageInfo;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export const CREDENTIALS_ROW_ID = 'primary';

export function normalizeStoreDomain(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (candidate.startsWith('https://') || candidate.startsWith('http://')) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
        return null;
      }
      candidate = parsed.hostname.toLowerCase();
    } catch {
      return null;
    }
  } else {
    // Reject paths, queries, fragments, ports, or userinfo in bare host input
    if (/[/?#@:\s]/.test(candidate)) {
      return null;
    }
  }

  if (!SAFE_HOST_REGEX.test(candidate) || !candidate.endsWith(ALLOWED_DOMAIN_SUFFIX)) {
    return null;
  }
  return candidate;
}

export function getShopifyConfig(env: ShopifyEnv): ShopifyConfig {
  const normalizedDomain = normalizeStoreDomain(env.SHOPIFY_STORE_DOMAIN || '');
  const storeDomain = normalizedDomain || DEFAULT_STORE_DOMAIN;

  const rawVersion = (env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION).trim();
  const apiVersion = SAFE_API_VERSION_REGEX.test(rawVersion) ? rawVersion : DEFAULT_API_VERSION;

  const accessToken = (env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim();
  const webhookSecret = (env.SHOPIFY_WEBHOOK_SECRET || '').trim();

  return {
    storeDomain,
    apiVersion,
    hasToken: accessToken.length > 0,
    accessToken,
    webhookSecret,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(rawKey: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawKey));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

const ENC_PREFIX = 'enc:v1:';

export async function encryptSecretValue(plaintext: string, rawKey?: string): Promise<string> {
  if (!plaintext) return '';
  const keyStr = (rawKey || '').trim();
  if (!keyStr) return plaintext;

  const key = await deriveAesKey(keyStr);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  return `${ENC_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuffer))}`;
}

export async function decryptSecretValue(stored: string, rawKey?: string): Promise<string> {
  if (!stored) return '';
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  const keyStr = (rawKey || '').trim();
  if (!keyStr) {
    throw new Error('TOKEN_ENCRYPTION_KEY is required to decrypt stored Shopify credentials.');
  }
  const remainder = stored.slice(ENC_PREFIX.length);
  const sepIdx = remainder.indexOf(':');
  if (sepIdx <= 0) {
    throw new Error('Stored credential ciphertext is malformed.');
  }
  const iv = base64ToBytes(remainder.slice(0, sepIdx));
  const ciphertext = base64ToBytes(remainder.slice(sepIdx + 1));
  const key = await deriveAesKey(keyStr);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return new TextDecoder().decode(plainBuffer);
}

export function buildPublicCredentialsStatus(
  creds: StoredShopifyCredentials,
  meta: { d1Bound: boolean; encryptionEnabled: boolean; source: 'd1' | 'env' | 'memory' | 'none'; message?: string }
): PublicShopifyCredentialsStatus {
  const secret = creds.clientSecret || '';
  const token = creds.accessToken || '';
  return {
    d1Bound: meta.d1Bound,
    encryptionEnabled: meta.encryptionEnabled,
    source: meta.source,
    storeUrl: creds.storeUrl || DEFAULT_STORE_DOMAIN,
    apiVersion: SAFE_API_VERSION_REGEX.test(creds.apiVersion) ? creds.apiVersion : DEFAULT_API_VERSION,
    clientId: creds.clientId || '',
    hasClientSecret: secret.length > 0,
    clientSecretLast4: secret.length >= 4 ? secret.slice(-4) : secret.length > 0 ? '****' : '',
    hasAccessToken: token.length > 0,
    tokenPrefix: token.length > 0 ? token.slice(0, 6) : '',
    tokenLast4: token.length >= 4 ? token.slice(-4) : '',
    tokenScope: creds.tokenScope || '',
    tokenExpiresIn: typeof creds.tokenExpiresIn === 'number' ? creds.tokenExpiresIn : null,
    tokenExpiresAt: creds.tokenExpiresAt || null,
    tokenGeneratedAt: creds.tokenGeneratedAt || null,
    updatedAt: creds.updatedAt || null,
    message: meta.message,
  };
}

interface RawCredentialsRow {
  store_url: string;
  api_version: string;
  client_id: string;
  client_secret: string;
  access_token: string;
  token_scope: string;
  token_expires_in: number | null;
  token_expires_at: string | null;
  token_generated_at: string | null;
  updated_at: string;
}

export async function readCredentialsFromD1(env: ShopifyEnv): Promise<StoredShopifyCredentials | null> {
  if (!env.DB) return null;
  const row = await env.DB.prepare(
    `SELECT store_url, api_version, client_id, client_secret, access_token,
            token_scope, token_expires_in, token_expires_at, token_generated_at, updated_at
     FROM shopify_credentials
     WHERE id = ?`
  )
    .bind(CREDENTIALS_ROW_ID)
    .first<RawCredentialsRow>();

  if (!row) return null;

  const clientSecret = await decryptSecretValue(row.client_secret || '', env.TOKEN_ENCRYPTION_KEY);
  const accessToken = await decryptSecretValue(row.access_token || '', env.TOKEN_ENCRYPTION_KEY);

  return {
    storeUrl: normalizeStoreDomain(row.store_url || '') || DEFAULT_STORE_DOMAIN,
    apiVersion: SAFE_API_VERSION_REGEX.test(row.api_version || '') ? row.api_version : DEFAULT_API_VERSION,
    clientId: (row.client_id || '').trim(),
    clientSecret,
    accessToken,
    tokenScope: row.token_scope || '',
    tokenExpiresIn: typeof row.token_expires_in === 'number' ? row.token_expires_in : null,
    tokenExpiresAt: row.token_expires_at || null,
    tokenGeneratedAt: row.token_generated_at || null,
    updatedAt: row.updated_at || null,
  };
}

export async function saveCredentialsToD1(
  env: ShopifyEnv,
  creds: StoredShopifyCredentials
): Promise<void> {
  if (!env.DB) {
    throw new Error('Cloudflare D1 binding (DB) is not configured.');
  }
  const encryptedSecret = await encryptSecretValue(creds.clientSecret, env.TOKEN_ENCRYPTION_KEY);
  const encryptedToken = await encryptSecretValue(creds.accessToken, env.TOKEN_ENCRYPTION_KEY);
  const updatedAt = creds.updatedAt || new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO shopify_credentials (
      id, store_url, api_version, client_id, client_secret, access_token,
      token_scope, token_expires_in, token_expires_at, token_generated_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      store_url = excluded.store_url,
      api_version = excluded.api_version,
      client_id = excluded.client_id,
      client_secret = excluded.client_secret,
      access_token = excluded.access_token,
      token_scope = excluded.token_scope,
      token_expires_in = excluded.token_expires_in,
      token_expires_at = excluded.token_expires_at,
      token_generated_at = excluded.token_generated_at,
      updated_at = excluded.updated_at`
  )
    .bind(
      CREDENTIALS_ROW_ID,
      creds.storeUrl,
      creds.apiVersion,
      creds.clientId,
      encryptedSecret,
      encryptedToken,
      creds.tokenScope || '',
      creds.tokenExpiresIn,
      creds.tokenExpiresAt,
      creds.tokenGeneratedAt,
      updatedAt
    )
    .run();
}

export async function renewStoredShopifyToken(env: ShopifyEnv): Promise<
  | { ok: true; creds: StoredShopifyCredentials; renewedAt: string; grantUsed: 'refresh_token' | 'client_credentials' }
  | { ok: false; status: number; error: string }
> {
  if (!env.DB) {
    return { ok: false, status: 503, error: 'Cloudflare D1 binding (DB) is required.' };
  }

  let stored: StoredShopifyCredentials | null = null;
  try {
    stored = await readCredentialsFromD1(env);
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to read stored credentials from Cloudflare D1.',
    };
  }

  const storeUrl =
    stored?.storeUrl || normalizeStoreDomain(env.SHOPIFY_STORE_DOMAIN || '') || '';
  const clientId = (stored?.clientId || env.SHOPIFY_CLIENT_ID || '').trim();
  const clientSecret = (stored?.clientSecret || env.SHOPIFY_CLIENT_SECRET || '').trim();
  const apiVersion =
    stored?.apiVersion ||
    (SAFE_API_VERSION_REGEX.test((env.SHOPIFY_API_VERSION || '').trim())
      ? (env.SHOPIFY_API_VERSION || '').trim()
      : '2025-01');

  if (!storeUrl || !clientId || !clientSecret) {
    return {
      ok: false,
      status: 400,
      error:
        'Missing complete Shopify credentials (store_url, client_id, client_secret) in D1.',
    };
  }

  const existingRefresh = await readRefreshTokenRecordD1(env.DB);
  let grantUsed: 'refresh_token' | 'client_credentials' = 'client_credentials';
  let tokenResult:
    | { ok: true; accessToken: string; refreshToken?: string; scope: string; expiresIn: number | null; expiresAt: string | null }
    | { ok: false; status: number; error: string };

  // Prefer Shopify's refresh_token grant if Shopify issued one; otherwise fall back to client_credentials
  const decryptedShopifyRt = await decryptStoredShopifyRefreshToken(env, existingRefresh);
  if (decryptedShopifyRt) {
    const rtResult = await requestShopifyRefreshTokenGrant({
      storeUrl,
      clientId,
      clientSecret,
      refreshToken: decryptedShopifyRt,
    });
    if (rtResult.ok) {
      grantUsed = 'refresh_token';
      tokenResult = rtResult;
    } else {
      tokenResult = await requestShopifyClientCredentialsToken({
        storeUrl,
        clientId,
        clientSecret,
      });
    }
  } else {
    tokenResult = await requestShopifyClientCredentialsToken({
      storeUrl,
      clientId,
      clientSecret,
    });
  }

  if (!tokenResult.ok) {
    return tokenResult;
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
    await saveCredentialsToD1(env, updated);
    await recordRefreshCompletedD1(env, existingRefresh, {
      shopifyRefreshToken: tokenResult.refreshToken,
      nowIso,
    });
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error:
        err instanceof Error
          ? err.message
          : 'Token was renewed, but saving it to Cloudflare D1 failed.',
    };
  }

  return { ok: true, creds: updated, renewedAt: nowIso, grantUsed };
}

export async function resolveShopifyConfig(env: ShopifyEnv): Promise<ShopifyConfig> {
  const base = getShopifyConfig(env);
  try {
    let dbCreds = await readCredentialsFromD1(env);
    if (dbCreds) {
      // Automatically renew if expiring soon or past the daily 11:00 PM Manila Time window
      const check = shouldAutoRenewShopifyToken(dbCreds);
      if (check.renew && env.DB) {
        const renewed = await renewStoredShopifyToken(env);
        if (renewed.ok) {
          dbCreds = renewed.creds;
        }
      }
      const token = dbCreds.accessToken.trim() || base.accessToken;
      return {
        storeDomain: dbCreds.storeUrl || base.storeDomain,
        apiVersion: dbCreds.apiVersion || base.apiVersion,
        hasToken: token.length > 0,
        accessToken: token,
        webhookSecret: base.webhookSecret,
        tokenScope: dbCreds.tokenScope || '',
      };
    }
  } catch {
    // Fall back safely to env config if DB table not migrated or key missing
  }
  return base;
}

export async function requestShopifyClientCredentialsToken(params: {
  storeUrl: string;
  clientId: string;
  clientSecret: string;
}): Promise<
  | {
      ok: true;
      accessToken: string;
      refreshToken?: string;
      scope: string;
      expiresIn: number | null;
      expiresAt: string | null;
    }
  | { ok: false; status: number; error: string }
> {
  const safeDomain = normalizeStoreDomain(params.storeUrl);
  if (!safeDomain) {
    return {
      ok: false,
      status: 400,
      error: 'Store URL must be a valid *.myshopify.com domain.',
    };
  }
  const clientId = params.clientId.trim();
  const clientSecret = params.clientSecret.trim();
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      status: 400,
      error: 'Stored client_id and client_secret are both required to generate a token.',
    };
  }

  const tokenUrl = new URL(`https://${safeDomain}/admin/oauth/access_token`);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const form = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    });

    const response = await fetch(tokenUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      const errDesc = String(parsed.error_description || parsed.error || '').trim().slice(0, 180);
      return {
        ok: false,
        status: response.status >= 400 && response.status < 500 ? response.status : 502,
        error: errDesc
          ? `Shopify rejected token request (HTTP ${response.status}): ${errDesc}`
          : `Shopify rejected token request (HTTP ${response.status}). Verify store_url, client_id, and client_secret.`,
      };
    }

    const accessToken = typeof parsed.access_token === 'string' ? parsed.access_token.trim() : '';
    if (!accessToken) {
      return {
        ok: false,
        status: 502,
        error: 'Shopify response did not include an access_token field.',
      };
    }

    const refreshToken =
      typeof parsed.refresh_token === 'string' && parsed.refresh_token.trim()
        ? parsed.refresh_token.trim()
        : undefined;
    const scope = typeof parsed.scope === 'string' ? parsed.scope.trim() : '';
    const rawExpires = Number(parsed.expires_in);
    const expiresIn = Number.isFinite(rawExpires) && rawExpires > 0 ? Math.round(rawExpires) : null;
    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;

    return { ok: true, accessToken, refreshToken, scope, expiresIn, expiresAt };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Unable to reach Shopify token endpoint.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function buildShopifyUrl(config: ShopifyConfig, resourcePath: string): URL {
  if (!SAFE_HOST_REGEX.test(config.storeDomain) || !config.storeDomain.endsWith(ALLOWED_DOMAIN_SUFFIX)) {
    throw new Error('Invalid Shopify store domain configuration.');
  }
  const cleanPath = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`;
  return new URL(`https://${config.storeDomain}/admin/api/${config.apiVersion}${cleanPath}`);
}

export function validateSafeHttpsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export async function shopifyRequest(
  config: ShopifyConfig,
  resourcePath: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: unknown; error?: string; nextPageInfo?: string | null }> {
  const url = buildShopifyUrl(config, resourcePath);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const headers = new Headers(options.headers);
    headers.set('Content-Type', 'application/json');
    headers.set('X-Shopify-Access-Token', config.accessToken);

    const response = await fetch(url.toString(), {
      ...options,
      signal: controller.signal,
      headers,
    });

    const nextPageInfo = extractNextPageInfo(response.headers.get('Link'));

    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text.slice(0, 500) };
    }

    if (!response.ok) {
      let detail = '';
      if (parsed && typeof parsed === 'object' && 'errors' in parsed) {
        const rawErr = (parsed as { errors?: unknown }).errors;
        if (typeof rawErr === 'string') {
          detail = rawErr;
        } else if (rawErr && typeof rawErr === 'object') {
          detail = JSON.stringify(rawErr);
        }
      }
      const cleanDetail = detail.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 220);
      return {
        ok: false,
        status: response.status,
        data: parsed,
        nextPageInfo: null,
        error: cleanDetail
          ? `Shopify API returned HTTP ${response.status}: ${cleanDetail}`
          : `Shopify API returned HTTP ${response.status}`,
      };
    }

    return { ok: true, status: response.status, data: parsed, nextPageInfo };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network request to Shopify failed';
    return { ok: false, status: 502, data: null, nextPageInfo: null, error: message };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Constant-time Shopify HMAC-SHA256 webhook verification using standard Web Crypto API.
 * Compatible with Cloudflare Workers / Pages Functions and Node 22+.
 */
export async function verifyShopifyHmac(
  rawBody: string,
  providedBase64Hmac: string,
  secret: string
): Promise<boolean> {
  if (!secret || !providedBase64Hmac) return false;
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
    const sigBytes = new Uint8Array(sigBuffer);
    let binary = '';
    for (let i = 0; i < sigBytes.length; i += 1) {
      binary += String.fromCharCode(sigBytes[i]);
    }
    const computedBase64 = btoa(binary);

    if (computedBase64.length !== providedBase64Hmac.trim().length) {
      return false;
    }
    let mismatch = 0;
    const expected = providedBase64Hmac.trim();
    for (let i = 0; i < computedBase64.length; i += 1) {
      mismatch |= computedBase64.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return mismatch === 0;
  } catch {
    return false;
  }
}

function stripHtmlText(input: string): string {
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function formatSalesChannel(rawSource: unknown): string {
  const s = String(rawSource || '').trim().toLowerCase();
  if (!s || s === 'web') return 'Online Store';
  if (s === 'pos') return 'Point of Sale';
  if (s === 'shopify_draft_order') return 'Draft Orders';
  if (s === 'iphone' || s === 'android') return 'Mobile App';
  return s.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function normalizeShopifyOrderEvent(raw: Record<string, unknown>) {
  const id = String(raw.id || `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const verb = String(raw.verb || '').toLowerCase();
  const subjectType = String(raw.subject_type || '').toLowerCase();
  const rawMessage = stripHtmlText(String(raw.message || raw.body || raw.description || 'Order updated.'));
  const rawDetail = raw.body && raw.message ? stripHtmlText(String(raw.body)) : '';
  const author = String(raw.author || 'Shopify').trim() || 'Shopify';
  const timestamp = String(raw.created_at || new Date().toISOString());

  let type:
    | 'comment'
    | 'payment'
    | 'fulfillment'
    | 'email'
    | 'risk'
    | 'note'
    | 'system'
    | 'refund'
    | 'cancel'
    | 'edit' = 'system';

  const haystack = `${verb} ${subjectType} ${rawMessage}`.toLowerCase();
  if (verb === 'comment' || haystack.includes('comment')) type = 'comment';
  else if (haystack.includes('email') || haystack.includes('confirmation email')) type = 'email';
  else if (haystack.includes('refund')) type = 'refund';
  else if (haystack.includes('cancel')) type = 'cancel';
  else if (haystack.includes('risk') || haystack.includes('fraud')) type = 'risk';
  else if (haystack.includes('fulfill') || haystack.includes('ship') || haystack.includes('deliver')) type = 'fulfillment';
  else if (haystack.includes('payment') || haystack.includes('paid') || haystack.includes('captured') || haystack.includes('authorized')) type = 'payment';
  else if (haystack.includes('note')) type = 'note';
  else if (haystack.includes('edit') || haystack.includes('updated')) type = 'edit';

  return {
    id: `shp-ev-${id}`,
    type,
    message: rawMessage.slice(0, 500),
    detail: rawDetail ? rawDetail.slice(0, 500) : undefined,
    author: author.slice(0, 120),
    timestamp,
    source: 'shopify' as const,
  };
}

export function normalizeShopifyOrder(raw: Record<string, unknown>) {
  const customer = (raw.customer as Record<string, unknown> | undefined) || {};
  const shipping = (raw.shipping_address as Record<string, unknown> | undefined) || {};
  const billing = (raw.billing_address as Record<string, unknown> | undefined) || {};
  const lineItems = Array.isArray(raw.line_items) ? raw.line_items : [];
  const fulfillments = Array.isArray(raw.fulfillments) ? raw.fulfillments : [];
  const latestFulfillment = (fulfillments[0] as Record<string, unknown> | undefined) || {};
  const shippingLines = Array.isArray(raw.shipping_lines) ? raw.shipping_lines : [];
  const firstShippingLine = (shippingLines[0] as Record<string, unknown> | undefined) || {};
  const noteAttributes = Array.isArray(raw.note_attributes) ? raw.note_attributes : [];

  const firstName = String(customer.first_name || shipping.first_name || billing.first_name || '').trim();
  const lastName = String(customer.last_name || shipping.last_name || billing.last_name || '').trim();
  const fullName = `${firstName} ${lastName}`.trim() || String(raw.email || 'Walk-in Customer');

  const rawFulfillmentStatus = String(raw.fulfillment_status || '').toLowerCase();
  const cancelledAt = raw.cancelled_at ? String(raw.cancelled_at) : null;
  let fulfillmentStatus: 'Unfulfilled' | 'Partially fulfilled' | 'Fulfilled' | 'Restocked' = 'Unfulfilled';
  if (rawFulfillmentStatus === 'fulfilled') {
    fulfillmentStatus = 'Fulfilled';
  } else if (rawFulfillmentStatus === 'partial') {
    fulfillmentStatus = 'Partially fulfilled';
  } else if (rawFulfillmentStatus === 'restocked') {
    fulfillmentStatus = 'Restocked';
  }

  let status = 'Pending';
  if (cancelledAt) {
    status = 'Cancelled';
  } else if (rawFulfillmentStatus === 'fulfilled') {
    const shipmentStatus = String(latestFulfillment.shipment_status || '').toLowerCase();
    status = shipmentStatus === 'delivered' ? 'Delivered' : 'Shipped';
  } else if (rawFulfillmentStatus === 'partial') {
    status = 'Processing';
  } else if (String(raw.financial_status || '').toLowerCase() === 'paid') {
    status = 'Processing';
  }

  const city = String(shipping.city || billing.city || 'Metro Manila');
  const province = String(shipping.province || billing.province || 'NCR');
  const region = /cebu|iloilo|bacolod|visayas|leyte|bohol/i.test(`${city} ${province}`)
    ? 'Visayas'
    : /davao|cagayan|zamboanga|mindanao|gensan/i.test(`${city} ${province}`)
      ? 'Mindanao'
      : /manila|makati|taguig|quezon|pasig|mandaluyong|pasay|parañaque|las piñas|alabang|muntinlupa|caloocan|marikina|valenzuela|san juan/i.test(
            `${city} ${province}`
          )
        ? 'Metro Manila'
        : 'Luzon';

  const shippingAddress = [shipping.address1, shipping.address2, city, province, shipping.zip]
    .filter(Boolean)
    .join(', ');
  const billingAddress = [billing.address1, billing.address2, billing.city, billing.province, billing.zip]
    .filter(Boolean)
    .join(', ');

  const totalPrice = Number(raw.total_price || 0);
  const subtotalPrice = raw.subtotal_price !== undefined ? Number(raw.subtotal_price || 0) : undefined;
  const totalTax = raw.total_tax !== undefined ? Number(raw.total_tax || 0) : undefined;
  const shippingFeeFromSet = (
    raw.total_shipping_price_set as { shop_money?: { amount?: unknown } } | undefined
  )?.shop_money?.amount;
  const shippingFeePhp =
    shippingFeeFromSet !== undefined
      ? Number(shippingFeeFromSet || 0)
      : shippingLines.length > 0
        ? shippingLines.reduce(
            (sum, sl) => sum + Number((sl as Record<string, unknown>).price || 0),
            0
          )
        : undefined;
  const rawWeightGrams = Number(raw.total_weight);
  const totalWeightKg = Number.isFinite(rawWeightGrams) ? Math.round((rawWeightGrams / 1000) * 100) / 100 : undefined;

  const additionalDetails = noteAttributes
    .map((attr) => {
      const a = (attr && typeof attr === 'object' ? attr : {}) as Record<string, unknown>;
      return {
        name: String(a.name || '').trim(),
        value: String(a.value ?? '').trim(),
      };
    })
    .filter((a) => a.name);

  const locationAttr = additionalDetails.find((a) => /location/i.test(a.name));
  const fulfillmentLocation =
    String(latestFulfillment.location_id || '') ||
    locationAttr?.value ||
    'Valenzuela Main Hub';

  const paymentMethod =
    Array.isArray(raw.payment_gateway_names) && raw.payment_gateway_names[0]
      ? String(raw.payment_gateway_names[0])
      : 'Shopify Payments';
  const createdAt = String(raw.created_at || new Date().toISOString());
  const updatedAt = String(raw.updated_at || createdAt);
  const confirmationNumber = raw.confirmation_number ? String(raw.confirmation_number) : undefined;
  const checkoutId = raw.checkout_id ? String(raw.checkout_id) : undefined;
  const salesChannel = formatSalesChannel(raw.source_name);
  const customerOrdersCount = Number.isFinite(Number(customer.orders_count))
    ? Number(customer.orders_count)
    : undefined;

  const initialTimeline: Array<{
    id: string;
    type: 'payment' | 'fulfillment' | 'email' | 'risk' | 'note' | 'system' | 'cancel';
    message: string;
    detail?: string;
    author?: string;
    timestamp: string;
    source: 'shopify';
  }> = [];

  if (cancelledAt) {
    initialTimeline.push({
      id: `tl-cancel-${String(raw.id || '0')}`,
      type: 'cancel',
      message: 'This order was cancelled.',
      detail: raw.cancel_reason ? `Reason: ${String(raw.cancel_reason)}` : undefined,
      author: 'Shopify',
      timestamp: cancelledAt,
      source: 'shopify',
    });
  }
  if (fulfillmentStatus === 'Fulfilled' || fulfillmentStatus === 'Partially fulfilled') {
    initialTimeline.push({
      id: `tl-ful-${String(raw.id || '0')}`,
      type: 'fulfillment',
      message:
        fulfillmentStatus === 'Fulfilled'
          ? `Order marked as fulfilled${latestFulfillment.tracking_number ? ` (tracking ${String(latestFulfillment.tracking_number)})` : ''}.`
          : 'Order partially fulfilled.',
      detail: latestFulfillment.tracking_company ? `Carrier: ${String(latestFulfillment.tracking_company)}` : undefined,
      author: 'Shopify',
      timestamp: String(latestFulfillment.created_at || updatedAt),
      source: 'shopify',
    });
  }
  if (raw.note) {
    initialTimeline.push({
      id: `tl-note-${String(raw.id || '0')}`,
      type: 'note',
      message: 'Note added to this order.',
      detail: String(raw.note),
      author: fullName,
      timestamp: createdAt,
      source: 'shopify',
    });
  }
  if (String(raw.financial_status || '').toLowerCase() === 'paid') {
    initialTimeline.push({
      id: `tl-pay-${String(raw.id || '0')}`,
      type: 'payment',
      message: `A ₱${totalPrice.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PHP payment was processed via ${paymentMethod}.`,
      author: 'Shopify',
      timestamp: createdAt,
      source: 'shopify',
    });
  }
  if (confirmationNumber) {
    initialTimeline.push({
      id: `tl-conf-${String(raw.id || '0')}`,
      type: 'system',
      message: `Confirmation #${confirmationNumber} was generated for this order.`,
      author: 'Shopify',
      timestamp: createdAt,
      source: 'shopify',
    });
  }
  initialTimeline.push({
    id: `tl-placed-${String(raw.id || '0')}`,
    type: 'system',
    message: `${fullName} placed this order on ${salesChannel}${checkoutId ? ` (checkout #${checkoutId})` : ''}.`,
    author: fullName,
    timestamp: createdAt,
    source: 'shopify',
  });

  return {
    id: String(raw.name || `#${raw.id || ''}`),
    shopifyOrderId: String(raw.id || ''),
    customerName: fullName,
    customerEmail: String(raw.email || customer.email || ''),
    customerPhone: String(shipping.phone || customer.phone || billing.phone || ''),
    createdAt,
    totalPhp: totalPrice,
    subtotalPhp: Number.isFinite(subtotalPrice) ? subtotalPrice : undefined,
    shippingFeePhp: Number.isFinite(shippingFeePhp) ? shippingFeePhp : undefined,
    taxPhp: Number.isFinite(totalTax) ? totalTax : undefined,
    taxesIncluded: Boolean(raw.taxes_included),
    totalWeightKg,
    refundedPhp: 0,
    refunds: [],
    paymentMethod,
    paymentStatus: String(raw.financial_status || 'pending'),
    status,
    fulfillmentStatus,
    salesChannel,
    shippingMethod: String(firstShippingLine.title || 'Standard Shipping'),
    fulfillmentLocation,
    shippingAddress,
    billingAddress: billingAddress && billingAddress !== shippingAddress ? billingAddress : undefined,
    city,
    region,
    courier: String(latestFulfillment.tracking_company || 'Uratex Dedicated Fleet'),
    trackingNumber: String(latestFulfillment.tracking_number || ''),
    trackingUrl: validateSafeHttpsUrl(String(latestFulfillment.tracking_url || '')),
    eta: latestFulfillment.shipment_status === 'delivered' ? 'Delivered' : 'Scheduled 2–5 business days',
    confirmationNumber,
    checkoutId,
    fraudRisk: 'Low' as const,
    customerOrdersCount,
    additionalDetails: additionalDetails.length > 0 ? additionalDetails : undefined,
    timeline: initialTimeline,
    items: lineItems.map((item) => {
      const li = item as Record<string, unknown>;
      const rawProps = Array.isArray(li.properties) ? li.properties : [];
      const properties = rawProps
        .map((prop) => {
          const p = (prop && typeof prop === 'object' ? prop : {}) as Record<string, unknown>;
          return {
            name: String(p.name || '').trim(),
            value: String(p.value ?? '').trim(),
          };
        })
        .filter((p) => p.name);
      return {
        sku: String(li.sku || 'URX-SKU'),
        name: String(li.title || 'Uratex Product'),
        variant: String(li.variant_title || 'Standard'),
        quantity: Number(li.quantity || 1),
        unitPricePhp: Number(li.price || 0),
        properties: properties.length > 0 ? properties : undefined,
      };
    }),
    notes: raw.note
      ? [
          {
            id: `sn-${String(raw.id || '0')}`,
            author: 'Shopify Order Note',
            body: String(raw.note),
            createdAt: updatedAt,
          },
        ]
      : [],
    tags:
      typeof raw.tags === 'string' && raw.tags.trim()
        ? raw.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
    trackingHistory: [
      {
        id: `t-sync-${String(raw.id || '0')}`,
        stage: status === 'Delivered' ? 'Delivered' : status === 'Shipped' ? 'In Transit' : 'Synced from Shopify',
        location: city,
        timestamp: updatedAt,
        detail: `Status: ${status} · Fulfillment: ${fulfillmentStatus}`,
      },
    ],
    source: 'shopify' as const,
  };
}

export function normalizeShopifyProductVariants(raw: Record<string, unknown>) {
  const variants = Array.isArray(raw.variants) ? raw.variants : [];
  const title = String(raw.title || 'Uratex Product').trim();
  const productType = String(raw.product_type || '').trim();
  const hint = `${productType} ${title}`.toLowerCase();

  let category:
    | 'Orthocare'
    | 'Foam Mattresses'
    | 'Specialty Mattresses'
    | 'Pillows & Accessories'
    | 'Bed Frames' = 'Foam Mattresses';
  if (/ortho|spine|chiro|orthocare/.test(hint)) {
    category = 'Orthocare';
  } else if (/pillow|topper|protector|sheet|cushion|bolster|accessor/.test(hint)) {
    category = 'Pillows & Accessories';
  } else if (/bed\s*frame|frame|base|headboard|box\s*spring|divan/.test(hint)) {
    category = 'Bed Frames';
  } else if (/senso|visco|memory|latex|spring|pocket|trifold|sofa\s*bed|specialty|premium/.test(hint)) {
    category = 'Specialty Mattresses';
  }

  const imageObj = raw.image as { src?: unknown } | undefined;
  const imagesArr = Array.isArray(raw.images) ? raw.images : [];
  const firstImgSrc = String(
    imageObj?.src || (imagesArr[0] as { src?: unknown } | undefined)?.src || ''
  );
  const imageUrl = validateSafeHttpsUrl(firstImgSrc) || undefined;

  return variants.map((vRaw) => {
    const v = (vRaw && typeof vRaw === 'object' ? vRaw : {}) as Record<string, unknown>;
    const variantTitle = String(v.title || '').trim();
    const rawSku = String(v.sku || '').trim();
    const sku = rawSku || `SHP-${String(v.id || raw.id || 'ITEM')}`;
    const qty = Number(v.inventory_quantity);
    const onHand = Number.isFinite(qty) ? Math.max(0, Math.round(qty)) : 0;
    const price = Number(v.price);

    return {
      sku,
      name: title,
      category,
      sizeVariant: variantTitle && variantTitle !== 'Default Title' ? variantTitle : 'Standard',
      warehouse: 'Valenzuela Main Hub' as const,
      onHand,
      reserved: 0,
      reorderPoint: 10,
      unitPricePhp: Number.isFinite(price) && price >= 0 ? price : 0,
      imageUrl,
      lastRestocked: String(v.updated_at || raw.updated_at || new Date().toISOString()),
    };
  });
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
    },
  });
}

export function sanitizeOrderPatchBody(input: unknown, orderId: string): Record<string, unknown> {
  const { note, tags, shippingAddress, noteAttributes } = (
    input && typeof input === 'object' ? input : {}
  ) as {
    note?: unknown;
    tags?: unknown;
    shippingAddress?: unknown;
    noteAttributes?: unknown;
  };

  const payload: Record<string, unknown> = { id: orderId };
  if (typeof note === 'string') {
    payload.note = note.slice(0, 1000);
  }
  if (Array.isArray(tags)) {
    payload.tags = tags
      .filter((t): t is string => typeof t === 'string')
      .map((t) => t.trim().slice(0, 40))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof shippingAddress === 'string' && shippingAddress.trim()) {
    payload.shipping_address = { address1: shippingAddress.trim().slice(0, 200) };
  }
  if (Array.isArray(noteAttributes)) {
    payload.note_attributes = noteAttributes
      .map((item) => {
        const obj = (item && typeof item === 'object' ? item : {}) as {
          name?: unknown;
          value?: unknown;
        };
        const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
        const value = typeof obj.value === 'string' ? obj.value.trim().slice(0, 240) : '';
        return name ? { name, value } : null;
      })
      .filter((x): x is { name: string; value: string } => x !== null)
      .slice(0, 25);
  }
  return payload;
}

export function sanitizeCancelBody(input: unknown): { reason: string; restock: boolean } {
  const body = (input && typeof input === 'object' ? input : {}) as {
    reason?: unknown;
    restock?: unknown;
  };
  const allowedReasons = new Set(['customer', 'inventory', 'fraud', 'declined', 'other']);
  const reason =
    typeof body.reason === 'string' && allowedReasons.has(body.reason) ? body.reason : 'customer';
  return { reason, restock: Boolean(body.restock) };
}

export function sanitizeRefundBody(input: unknown): {
  amountPhp: number;
  reason: string;
  restock: boolean;
  notifyCustomer: boolean;
} {
  const body = (input && typeof input === 'object' ? input : {}) as {
    amountPhp?: unknown;
    reason?: unknown;
    restock?: unknown;
    notifyCustomer?: unknown;
  };
  const amount = Number(body.amountPhp);
  const amountPhp = Number.isFinite(amount) && amount > 0 ? Math.min(amount, 10000000) : 0;
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 250) : 'Customer refund';
  return {
    amountPhp: Math.round(amountPhp * 100) / 100,
    reason: reason || 'Customer refund',
    restock: Boolean(body.restock),
    notifyCustomer: body.notifyCustomer !== false,
  };
}

export function sanitizeFulfillmentBody(input: unknown): {
  courier: string;
  trackingNumber: string;
  trackingUrl: string;
  notifyCustomer: boolean;
  lineItems?: Array<{ sku: string; name?: string; quantity: number }>;
} {
  const body = (input && typeof input === 'object' ? input : {}) as {
    courier?: unknown;
    trackingNumber?: unknown;
    trackingUrl?: unknown;
    notifyCustomer?: unknown;
    lineItems?: unknown;
  };
  let lineItems: Array<{ sku: string; name?: string; quantity: number }> | undefined;
  if (Array.isArray(body.lineItems)) {
    const parsed: Array<{ sku: string; name?: string; quantity: number }> = [];
    for (const raw of body.lineItems.slice(0, 100)) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as { sku?: unknown; name?: unknown; quantity?: unknown };
      const qty = Math.floor(Number(item.quantity));
      if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) continue;
      const sku = typeof item.sku === 'string' ? item.sku.trim().slice(0, 80) : '';
      if (!sku) continue;
      parsed.push({
        sku,
        name: typeof item.name === 'string' ? item.name.trim().slice(0, 160) : undefined,
        quantity: qty,
      });
    }
    if (parsed.length > 0) lineItems = parsed;
  }
  return {
    courier:
      typeof body.courier === 'string' && body.courier.trim()
        ? body.courier.trim().slice(0, 80)
        : 'Uratex Dedicated Fleet',
    trackingNumber:
      typeof body.trackingNumber === 'string' ? body.trackingNumber.trim().slice(0, 80) : '',
    trackingUrl: validateSafeHttpsUrl(typeof body.trackingUrl === 'string' ? body.trackingUrl : ''),
    notifyCustomer: body.notifyCustomer !== false,
    ...(lineItems ? { lineItems } : {}),
  };
}

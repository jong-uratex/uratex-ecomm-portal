import { D1Database, decryptSecretValue, encryptSecretValue, normalizeStoreDomain, ShopifyEnv } from './shopify';

export const REFRESH_TOKEN_ROW_ID = 'shopify_refresh_token';

export interface StoredRefreshTokenRecord {
  source: 'shopify' | 'portal';
  tokenHash: string;
  encryptedShopifyRefreshToken: string;
  tokenPrefix: string;
  tokenLast4: string;
  issuedAt: string;
  lastRefreshedAt: string | null;
  refreshCount: number;
  schedule: 'daily_2300_manila';
}

export interface PublicRefreshTokenFields {
  hasRefreshToken: boolean;
  refreshTokenSource: 'shopify' | 'portal' | 'none';
  refreshTokenPrefix: string;
  refreshTokenLast4: string;
  refreshTokenIssuedAt: string | null;
  lastRefreshedAt: string | null;
  refreshCount: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export function generatePortalRefreshToken(): { raw: string; prefix: string; last4: string } {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const raw = `urx_rt_${bytesToBase64Url(bytes)}`;
  return {
    raw,
    prefix: 'urx_rt_',
    last4: raw.slice(-4),
  };
}

export async function hashRefreshToken(raw: string): Promise<string> {
  const encoded = new TextEncoder().encode(raw.trim());
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyStoredRefreshToken(
  candidate: string,
  record: StoredRefreshTokenRecord | null
): Promise<boolean> {
  if (!record || !record.tokenHash || !candidate.trim()) return false;
  const candidateHash = await hashRefreshToken(candidate.trim());
  return timingSafeHexEqual(candidateHash, record.tokenHash);
}

export function buildPublicRefreshTokenFields(
  record: StoredRefreshTokenRecord | null
): PublicRefreshTokenFields {
  if (!record || !record.tokenHash) {
    return {
      hasRefreshToken: false,
      refreshTokenSource: 'none',
      refreshTokenPrefix: '',
      refreshTokenLast4: '',
      refreshTokenIssuedAt: null,
      lastRefreshedAt: null,
      refreshCount: 0,
    };
  }
  return {
    hasRefreshToken: true,
    refreshTokenSource: record.source,
    refreshTokenPrefix: record.tokenPrefix || '',
    refreshTokenLast4: record.tokenLast4 || '',
    refreshTokenIssuedAt: record.issuedAt || null,
    lastRefreshedAt: record.lastRefreshedAt || null,
    refreshCount: Number(record.refreshCount || 0),
  };
}

export async function readRefreshTokenRecordD1(
  db: D1Database | undefined
): Promise<StoredRefreshTokenRecord | null> {
  if (!db) return null;
  const row = await db
    .prepare('SELECT state_json FROM workspace_snapshots WHERE id = ?')
    .bind(REFRESH_TOKEN_ROW_ID)
    .first<{ state_json: string }>();
  if (!row?.state_json) return null;
  try {
    const parsed = JSON.parse(row.state_json) as Partial<StoredRefreshTokenRecord>;
    if (!parsed || typeof parsed.tokenHash !== 'string' || !parsed.tokenHash) return null;
    return {
      source: parsed.source === 'shopify' ? 'shopify' : 'portal',
      tokenHash: parsed.tokenHash,
      encryptedShopifyRefreshToken:
        typeof parsed.encryptedShopifyRefreshToken === 'string'
          ? parsed.encryptedShopifyRefreshToken
          : '',
      tokenPrefix: typeof parsed.tokenPrefix === 'string' ? parsed.tokenPrefix : '',
      tokenLast4: typeof parsed.tokenLast4 === 'string' ? parsed.tokenLast4 : '',
      issuedAt: typeof parsed.issuedAt === 'string' ? parsed.issuedAt : '',
      lastRefreshedAt: typeof parsed.lastRefreshedAt === 'string' ? parsed.lastRefreshedAt : null,
      refreshCount: Number.isFinite(Number(parsed.refreshCount)) ? Number(parsed.refreshCount) : 0,
      schedule: 'daily_2300_manila',
    };
  } catch {
    return null;
  }
}

export async function issueAndSaveRefreshTokenD1(
  env: ShopifyEnv,
  options?: {
    shopifyRefreshToken?: string;
    nowIso?: string;
  }
): Promise<StoredRefreshTokenRecord | null> {
  if (!env.DB) return null;
  const nowIso = options?.nowIso || new Date().toISOString();
  const shopifyRt = (options?.shopifyRefreshToken || '').trim();
  const encryptionKey = (env.TOKEN_ENCRYPTION_KEY || '').trim();

  let record: StoredRefreshTokenRecord;
  if (shopifyRt) {
    const storedRt = encryptionKey
      ? await encryptSecretValue(shopifyRt, encryptionKey)
      : shopifyRt;
    record = {
      source: 'shopify',
      tokenHash: await hashRefreshToken(shopifyRt),
      encryptedShopifyRefreshToken: storedRt,
      tokenPrefix: shopifyRt.slice(0, 6),
      tokenLast4: shopifyRt.slice(-4),
      issuedAt: nowIso,
      lastRefreshedAt: null,
      refreshCount: 0,
      schedule: 'daily_2300_manila',
    };
  } else {
    const generated = generatePortalRefreshToken();
    record = {
      source: 'portal',
      tokenHash: await hashRefreshToken(generated.raw),
      encryptedShopifyRefreshToken: '',
      tokenPrefix: generated.prefix,
      tokenLast4: generated.last4,
      issuedAt: nowIso,
      lastRefreshedAt: null,
      refreshCount: 0,
      schedule: 'daily_2300_manila',
    };
  }

  await env.DB.prepare(
    `INSERT INTO workspace_snapshots (id, state_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
  )
    .bind(REFRESH_TOKEN_ROW_ID, JSON.stringify(record), nowIso)
    .run();

  return record;
}

export async function recordRefreshCompletedD1(
  env: ShopifyEnv,
  existing: StoredRefreshTokenRecord | null,
  options?: {
    shopifyRefreshToken?: string;
    nowIso?: string;
  }
): Promise<StoredRefreshTokenRecord | null> {
  if (!env.DB) return null;
  const nowIso = options?.nowIso || new Date().toISOString();
  const newShopifyRt = (options?.shopifyRefreshToken || '').trim();

  if (newShopifyRt) {
    const created = await issueAndSaveRefreshTokenD1(env, {
      shopifyRefreshToken: newShopifyRt,
      nowIso,
    });
    if (created) {
      const updated: StoredRefreshTokenRecord = {
        ...created,
        lastRefreshedAt: nowIso,
        refreshCount: (existing?.refreshCount || 0) + 1,
      };
      await env.DB.prepare(
        `INSERT INTO workspace_snapshots (id, state_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
      )
        .bind(REFRESH_TOKEN_ROW_ID, JSON.stringify(updated), nowIso)
        .run();
      return updated;
    }
  }

  if (!existing) {
    const created = await issueAndSaveRefreshTokenD1(env, { nowIso });
    if (!created) return null;
    const updated: StoredRefreshTokenRecord = {
      ...created,
      lastRefreshedAt: nowIso,
      refreshCount: 1,
    };
    await env.DB.prepare(
      `INSERT INTO workspace_snapshots (id, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
    )
      .bind(REFRESH_TOKEN_ROW_ID, JSON.stringify(updated), nowIso)
      .run();
    return updated;
  }

  const updated: StoredRefreshTokenRecord = {
    ...existing,
    lastRefreshedAt: nowIso,
    refreshCount: Number(existing.refreshCount || 0) + 1,
  };
  await env.DB.prepare(
    `INSERT INTO workspace_snapshots (id, state_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
  )
    .bind(REFRESH_TOKEN_ROW_ID, JSON.stringify(updated), nowIso)
    .run();
  return updated;
}

export async function clearRefreshTokenRecordD1(db: D1Database | undefined): Promise<void> {
  if (!db) return;
  await db.prepare('DELETE FROM workspace_snapshots WHERE id = ?').bind(REFRESH_TOKEN_ROW_ID).run();
}

export async function decryptStoredShopifyRefreshToken(
  env: ShopifyEnv,
  record: StoredRefreshTokenRecord | null
): Promise<string | null> {
  if (!record || record.source !== 'shopify' || !record.encryptedShopifyRefreshToken) return null;
  const key = (env.TOKEN_ENCRYPTION_KEY || '').trim();
  const stored = record.encryptedShopifyRefreshToken;
  if (stored.startsWith('enc:v1:')) {
    if (!key) return null;
    try {
      return await decryptSecretValue(stored, key);
    } catch {
      return null;
    }
  }
  return stored;
}

export async function requestShopifyRefreshTokenGrant(params: {
  storeUrl: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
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
    return { ok: false, status: 400, error: 'Store URL must be a valid *.myshopify.com domain.' };
  }
  const tokenUrl = new URL(`https://${safeDomain}/admin/oauth/access_token`);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: params.clientId.trim(),
      client_secret: params.clientSecret.trim(),
      refresh_token: params.refreshToken.trim(),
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
      return {
        ok: false,
        status: response.status >= 400 && response.status < 500 ? response.status : 502,
        error: String(parsed.error_description || parsed.error || `HTTP ${response.status}`),
      };
    }
    const accessToken = typeof parsed.access_token === 'string' ? parsed.access_token.trim() : '';
    if (!accessToken) {
      return { ok: false, status: 502, error: 'Shopify refresh response missing access_token.' };
    }
    const newRefreshToken =
      typeof parsed.refresh_token === 'string' && parsed.refresh_token.trim()
        ? parsed.refresh_token.trim()
        : undefined;
    const scope = typeof parsed.scope === 'string' ? parsed.scope.trim() : '';
    const rawExpires = Number(parsed.expires_in);
    const expiresIn = Number.isFinite(rawExpires) && rawExpires > 0 ? Math.round(rawExpires) : null;
    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;
    return { ok: true, accessToken, refreshToken: newRefreshToken, scope, expiresIn, expiresAt };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Network error calling Shopify refresh_token grant.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

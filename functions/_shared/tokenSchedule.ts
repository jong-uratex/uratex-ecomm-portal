export const MANILA_RENEW_HOUR_UTC = 15; // 15:00 UTC === 23:00 Asia/Manila (UTC+8, no DST)
export const TOKEN_EXPIRY_BUFFER_MS = 30 * 60 * 1000; // Renew if expiring within 30 minutes

export function getLastManila11pmUtc(now: Date = new Date()): Date {
  const candidate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), MANILA_RENEW_HOUR_UTC, 0, 0, 0)
  );
  if (candidate.getTime() > now.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() - 1);
  }
  return candidate;
}

export function getNextManila11pmUtc(now: Date = new Date()): Date {
  const candidate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), MANILA_RENEW_HOUR_UTC, 0, 0, 0)
  );
  if (candidate.getTime() <= now.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }
  return candidate;
}

export function shouldAutoRenewShopifyToken(
  creds: {
    storeUrl?: string;
    clientId?: string;
    clientSecret?: string;
    accessToken?: string;
    tokenGeneratedAt?: string | null;
    tokenExpiresAt?: string | null;
  } | null,
  now: Date = new Date()
): { renew: boolean; reason: string } {
  if (!creds) return { renew: false, reason: 'no_credentials' };
  const hasClientCreds = Boolean(
    creds.storeUrl?.trim() && creds.clientId?.trim() && creds.clientSecret?.trim()
  );
  if (!hasClientCreds) return { renew: false, reason: 'missing_client_credentials' };

  if (!creds.accessToken?.trim()) {
    return { renew: true, reason: 'missing_access_token' };
  }

  if (creds.tokenExpiresAt) {
    const expiresMs = Date.parse(creds.tokenExpiresAt);
    if (!Number.isNaN(expiresMs) && now.getTime() >= expiresMs - TOKEN_EXPIRY_BUFFER_MS) {
      return { renew: true, reason: 'expiring_soon' };
    }
  }

  const lastWindowMs = getLastManila11pmUtc(now).getTime();
  if (creds.tokenGeneratedAt) {
    const generatedMs = Date.parse(creds.tokenGeneratedAt);
    if (!Number.isNaN(generatedMs) && generatedMs < lastWindowMs) {
      return { renew: true, reason: 'past_daily_11pm_manila_window' };
    }
  }

  return { renew: false, reason: 'fresh' };
}

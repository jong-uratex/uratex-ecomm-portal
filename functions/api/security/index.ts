import { AuthEnv, requireAuth } from '../../_shared/auth';
import {
  addBlockedIpD1,
  clearLiveTrafficD1,
  extractClientMeta,
  isValidIpAddress,
  readSecurityOverviewD1,
  removeBlockedIpD1,
  updateSecuritySettingsD1,
} from '../../_shared/securityLog';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context, 'users:manage');
  if (!auth.ok) return auth.response;

  if (!context.env.DB) {
    return jsonResponse({
      d1Bound: false,
      traffic: [],
      auditLog: [],
      blockedIps: [],
      settings: { loggingMode: 'security_only', updatedAt: '', updatedBy: 'system' },
    });
  }

  try {
    const overview = await readSecurityOverviewD1(context.env.DB);
    return jsonResponse({
      d1Bound: true,
      ...overview,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unable to load security logs from D1.' },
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

  let body: {
    action?: unknown;
    ip?: unknown;
    reason?: unknown;
    loggingMode?: unknown;
  } = {};

  try {
    body = (await context.request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const meta = extractClientMeta(context.request);
  const action = typeof body.action === 'string' ? body.action : '';

  try {
    if (action === 'block_ip') {
      const ip = typeof body.ip === 'string' ? body.ip.trim() : '';
      if (!isValidIpAddress(ip)) {
        return jsonResponse({ error: 'Please provide a valid IPv4 or IPv6 address.' }, 400);
      }
      const reason = typeof body.reason === 'string' ? body.reason : '';
      const blockedIps = await addBlockedIpD1(context.env.DB, ip, reason, auth.user.email, meta.ip);
      const overview = await readSecurityOverviewD1(context.env.DB);
      return jsonResponse({ ok: true, blockedIps, auditLog: overview.auditLog });
    }

    if (action === 'unblock_ip') {
      const ip = typeof body.ip === 'string' ? body.ip.trim() : '';
      if (!isValidIpAddress(ip)) {
        return jsonResponse({ error: 'Please provide a valid IPv4 or IPv6 address.' }, 400);
      }
      const blockedIps = await removeBlockedIpD1(context.env.DB, ip, auth.user.email, meta.ip);
      const overview = await readSecurityOverviewD1(context.env.DB);
      return jsonResponse({ ok: true, blockedIps, auditLog: overview.auditLog });
    }

    if (action === 'update_settings') {
      const mode = body.loggingMode === 'all' ? 'all' : 'security_only';
      const settings = await updateSecuritySettingsD1(context.env.DB, mode, auth.user.email, meta.ip);
      const overview = await readSecurityOverviewD1(context.env.DB);
      return jsonResponse({ ok: true, settings, auditLog: overview.auditLog });
    }

    if (action === 'clear_traffic') {
      await clearLiveTrafficD1(context.env.DB, auth.user.email, meta.ip);
      const overview = await readSecurityOverviewD1(context.env.DB);
      return jsonResponse({ ok: true, traffic: overview.traffic, auditLog: overview.auditLog });
    }

    return jsonResponse({ error: 'Unsupported security action.' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unable to apply security action.' },
      500
    );
  }
};

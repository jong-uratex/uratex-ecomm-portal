import { D1Database } from './shopify';

export const SECURITY_TRAFFIC_ROW_ID = 'security_live_traffic';
export const SECURITY_AUDIT_ROW_ID = 'security_audit_log';
export const SECURITY_BLOCKED_IPS_ROW_ID = 'security_blocked_ips';
export const SECURITY_SETTINGS_ROW_ID = 'security_settings';

export const MAX_TRAFFIC_ENTRIES = 200;
export const MAX_AUDIT_ENTRIES = 250;

export type TrafficHitType =
  | 'login_success'
  | 'login_failed'
  | 'login_blocked'
  | 'blocked_ip'
  | 'webhook_ok'
  | 'webhook_rejected'
  | 'admin_action';

export type AuditSeverity = 'info' | 'warning' | 'critical';
export type AuditCategory = 'auth' | 'rbac' | 'firewall' | 'shopify' | 'security';
export type SecurityLoggingMode = 'security_only' | 'all';

export interface TrafficHit {
  id: string;
  type: TrafficHitType;
  timestamp: string;
  ip: string;
  country: string;
  city: string;
  method: string;
  path: string;
  status: number;
  actor: string;
  message: string;
  userAgent: string;
  referer: string;
}

export interface SecurityAuditEntry {
  id: string;
  timestamp: string;
  category: AuditCategory;
  severity: AuditSeverity;
  actor: string;
  ip: string;
  action: string;
  detail: string;
}

export interface BlockedIpEntry {
  ip: string;
  reason: string;
  blockedBy: string;
  blockedAt: string;
}

export interface SecuritySettings {
  loggingMode: SecurityLoggingMode;
  updatedAt: string;
  updatedBy: string;
}

export interface ClientRequestMeta {
  ip: string;
  country: string;
  city: string;
  userAgent: string;
  referer: string;
  method: string;
  path: string;
}

export function isValidIpAddress(raw: string): boolean {
  const ip = raw.trim();
  if (!ip || ip.length > 45) return false;
  // IPv4 validation
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length !== 4) return false;
    return parts.every((p) => {
      if (!/^\d{1,3}$/.test(p)) return false;
      const num = Number(p);
      return num >= 0 && num <= 255;
    });
  }
  // IPv6 validation
  if (ip.includes(':')) {
    return /^[0-9a-fA-F:]+$/.test(ip) && ip.split(':').length >= 3 && ip.split(':').length <= 8;
  }
  return false;
}

export function extractClientMeta(request: Request): ClientRequestMeta {
  const cfIp = request.headers.get('CF-Connecting-IP') || '';
  const forwarded = (request.headers.get('X-Forwarded-For') || '').split(',')[0]?.trim() || '';
  const realIp = request.headers.get('X-Real-IP') || '';
  const rawIp = (cfIp || forwarded || realIp || 'unknown').trim().slice(0, 64);

  const country = (request.headers.get('CF-IPCountry') || '').trim().toUpperCase().slice(0, 8);
  const city = (request.headers.get('CF-IPCity') || '').trim().slice(0, 64);
  const userAgent = (request.headers.get('User-Agent') || '').trim().slice(0, 260);
  const referer = (request.headers.get('Referer') || '').trim().slice(0, 240);

  let path = '/';
  try {
    const parsedUrl = new URL(request.url);
    path = `${parsedUrl.pathname}${parsedUrl.search}`.slice(0, 240);
  } catch {
    path = '/';
  }

  return {
    ip: rawIp || 'unknown',
    country,
    city,
    userAgent,
    referer,
    method: (request.method || 'GET').toUpperCase().slice(0, 12),
    path,
  };
}

export function prependBounded<T>(existing: T[], entry: T, maxItems: number): T[] {
  return [entry, ...existing].slice(0, maxItems);
}

async function readJsonSnapshotRow<T>(db: D1Database, rowId: string, fallback: T): Promise<T> {
  const row = await db
    .prepare('SELECT state_json FROM workspace_snapshots WHERE id = ?')
    .bind(rowId)
    .first<{ state_json: string }>();
  if (!row?.state_json) return fallback;
  try {
    return JSON.parse(row.state_json) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonSnapshotRow(db: D1Database, rowId: string, payload: unknown, nowIso: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO workspace_snapshots (id, state_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
    )
    .bind(rowId, JSON.stringify(payload), nowIso)
    .run();
}

export async function readSecuritySettingsD1(db: D1Database): Promise<SecuritySettings> {
  const raw = await readJsonSnapshotRow<Partial<SecuritySettings>>(db, SECURITY_SETTINGS_ROW_ID, {});
  return {
    loggingMode: raw.loggingMode === 'all' ? 'all' : 'security_only',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'system',
  };
}

export async function readBlockedIpsD1(db: D1Database): Promise<BlockedIpEntry[]> {
  const list = await readJsonSnapshotRow<unknown>(db, SECURITY_BLOCKED_IPS_ROW_ID, []);
  return Array.isArray(list) ? (list as BlockedIpEntry[]) : [];
}

export async function isIpBlockedD1(db: D1Database, ip: string): Promise<BlockedIpEntry | null> {
  const clean = ip.trim();
  if (!clean || clean === 'unknown') return null;
  const list = await readBlockedIpsD1(db);
  return list.find((entry) => entry.ip === clean) || null;
}

export async function appendLiveTrafficD1(
  db: D1Database,
  hit: Omit<TrafficHit, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): Promise<TrafficHit> {
  const nowIso = hit.timestamp || new Date().toISOString();
  const entry: TrafficHit = {
    ...hit,
    id: hit.id || `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowIso,
  };
  const existing = await readJsonSnapshotRow<unknown>(db, SECURITY_TRAFFIC_ROW_ID, []);
  const next = prependBounded(Array.isArray(existing) ? (existing as TrafficHit[]) : [], entry, MAX_TRAFFIC_ENTRIES);
  await writeJsonSnapshotRow(db, SECURITY_TRAFFIC_ROW_ID, next, nowIso);
  return entry;
}

export async function appendSecurityAuditD1(
  db: D1Database,
  audit: Omit<SecurityAuditEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): Promise<SecurityAuditEntry> {
  const nowIso = audit.timestamp || new Date().toISOString();
  const entry: SecurityAuditEntry = {
    ...audit,
    id: audit.id || `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowIso,
  };
  const existing = await readJsonSnapshotRow<unknown>(db, SECURITY_AUDIT_ROW_ID, []);
  const next = prependBounded(
    Array.isArray(existing) ? (existing as SecurityAuditEntry[]) : [],
    entry,
    MAX_AUDIT_ENTRIES
  );
  await writeJsonSnapshotRow(db, SECURITY_AUDIT_ROW_ID, next, nowIso);
  return entry;
}

export async function recordSecurityEventSafe(
  db: D1Database | undefined,
  params: {
    traffic?: Omit<TrafficHit, 'id' | 'timestamp'>;
    audit?: Omit<SecurityAuditEntry, 'id' | 'timestamp'>;
  }
): Promise<void> {
  if (!db) return;
  try {
    if (params.traffic) {
      await appendLiveTrafficD1(db, params.traffic);
    }
    if (params.audit) {
      await appendSecurityAuditD1(db, params.audit);
    }
  } catch {
    // Non-blocking: security telemetry failures must never break login or webhook handling.
  }
}

export async function readSecurityOverviewD1(db: D1Database) {
  const [traffic, auditLog, blockedIps, settings] = await Promise.all([
    readJsonSnapshotRow<TrafficHit[]>(db, SECURITY_TRAFFIC_ROW_ID, []),
    readJsonSnapshotRow<SecurityAuditEntry[]>(db, SECURITY_AUDIT_ROW_ID, []),
    readBlockedIpsD1(db),
    readSecuritySettingsD1(db),
  ]);
  return {
    traffic: Array.isArray(traffic) ? traffic : [],
    auditLog: Array.isArray(auditLog) ? auditLog : [],
    blockedIps,
    settings,
  };
}

export async function addBlockedIpD1(
  db: D1Database,
  ip: string,
  reason: string,
  actorEmail: string,
  actorIp: string
): Promise<BlockedIpEntry[]> {
  const nowIso = new Date().toISOString();
  const cleanIp = ip.trim();
  const existing = await readBlockedIpsD1(db);
  const filtered = existing.filter((entry) => entry.ip !== cleanIp);
  const next: BlockedIpEntry[] = [
    {
      ip: cleanIp,
      reason: reason.trim().slice(0, 180) || 'Manually blocked via Security Live Traffic',
      blockedBy: actorEmail,
      blockedAt: nowIso,
    },
    ...filtered,
  ].slice(0, 200);

  await writeJsonSnapshotRow(db, SECURITY_BLOCKED_IPS_ROW_ID, next, nowIso);
  await appendSecurityAuditD1(db, {
    category: 'firewall',
    severity: 'warning',
    actor: actorEmail,
    ip: actorIp,
    action: 'Blocked IP address',
    detail: `Blocked ${cleanIp} (${reason.trim().slice(0, 120) || 'manual block'}).`,
  });
  return next;
}

export async function removeBlockedIpD1(
  db: D1Database,
  ip: string,
  actorEmail: string,
  actorIp: string
): Promise<BlockedIpEntry[]> {
  const nowIso = new Date().toISOString();
  const cleanIp = ip.trim();
  const existing = await readBlockedIpsD1(db);
  const next = existing.filter((entry) => entry.ip !== cleanIp);
  await writeJsonSnapshotRow(db, SECURITY_BLOCKED_IPS_ROW_ID, next, nowIso);
  await appendSecurityAuditD1(db, {
    category: 'firewall',
    severity: 'info',
    actor: actorEmail,
    ip: actorIp,
    action: 'Unblocked IP address',
    detail: `Removed block for ${cleanIp}.`,
  });
  return next;
}

export async function updateSecuritySettingsD1(
  db: D1Database,
  loggingMode: SecurityLoggingMode,
  actorEmail: string,
  actorIp: string
): Promise<SecuritySettings> {
  const nowIso = new Date().toISOString();
  const next: SecuritySettings = {
    loggingMode: loggingMode === 'all' ? 'all' : 'security_only',
    updatedAt: nowIso,
    updatedBy: actorEmail,
  };
  await writeJsonSnapshotRow(db, SECURITY_SETTINGS_ROW_ID, next, nowIso);
  await appendSecurityAuditD1(db, {
    category: 'security',
    severity: 'info',
    actor: actorEmail,
    ip: actorIp,
    action: 'Updated traffic logging mode',
    detail: `Set logging mode to ${next.loggingMode === 'all' ? 'All requests' : 'Security-related traffic only'}.`,
  });
  return next;
}

export async function clearLiveTrafficD1(
  db: D1Database,
  actorEmail: string,
  actorIp: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  await writeJsonSnapshotRow(db, SECURITY_TRAFFIC_ROW_ID, [], nowIso);
  await appendSecurityAuditD1(db, {
    category: 'security',
    severity: 'warning',
    actor: actorEmail,
    ip: actorIp,
    action: 'Cleared Live Traffic feed',
    detail: 'Cleared stored live traffic log rows.',
  });
}

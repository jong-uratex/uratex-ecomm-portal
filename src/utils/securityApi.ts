import { authFetch } from './authApi';

export type TrafficHitType =
  | 'login_success'
  | 'login_failed'
  | 'login_blocked'
  | 'login_throttled'
  | 'blocked_ip'
  | 'webhook_ok'
  | 'webhook_rejected'
  | 'session_revoked'
  | 'admin_action';

export interface ActiveSessionView {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  role: string;
  createdAt: string;
  expiresAt: string;
  ip: string;
  country: string;
  city: string;
  userAgent: string;
  isCurrent: boolean;
}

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

export interface SecurityOverviewResponse {
  d1Bound: boolean;
  traffic: TrafficHit[];
  auditLog: SecurityAuditEntry[];
  blockedIps: BlockedIpEntry[];
  settings: SecuritySettings;
}

async function readJson<T>(res: Response): Promise<T | null> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSecurityOverview(): Promise<SecurityOverviewResponse> {
  const res = await authFetch('/api/security');
  const data = await readJson<SecurityOverviewResponse & { error?: string }>(res);
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error || `Failed to load security logs (HTTP ${res.status}).`);
  }
  return {
    d1Bound: Boolean(data.d1Bound),
    traffic: Array.isArray(data.traffic) ? data.traffic : [],
    auditLog: Array.isArray(data.auditLog) ? data.auditLog : [],
    blockedIps: Array.isArray(data.blockedIps) ? data.blockedIps : [],
    settings: data.settings || { loggingMode: 'security_only', updatedAt: '', updatedBy: 'system' },
  };
}

export async function blockIpAddress(ip: string, reason: string): Promise<{
  blockedIps: BlockedIpEntry[];
  auditLog: SecurityAuditEntry[];
}> {
  const res = await authFetch('/api/security', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'block_ip', ip, reason }),
  });
  const data = await readJson<{
    ok?: boolean;
    error?: string;
    blockedIps?: BlockedIpEntry[];
    auditLog?: SecurityAuditEntry[];
  }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to block IP address.');
  }
  return {
    blockedIps: data?.blockedIps || [],
    auditLog: data?.auditLog || [],
  };
}

export async function unblockIpAddress(ip: string): Promise<{
  blockedIps: BlockedIpEntry[];
  auditLog: SecurityAuditEntry[];
}> {
  const res = await authFetch('/api/security', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'unblock_ip', ip }),
  });
  const data = await readJson<{
    ok?: boolean;
    error?: string;
    blockedIps?: BlockedIpEntry[];
    auditLog?: SecurityAuditEntry[];
  }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to unblock IP address.');
  }
  return {
    blockedIps: data?.blockedIps || [],
    auditLog: data?.auditLog || [],
  };
}

export async function updateSecurityLoggingMode(loggingMode: SecurityLoggingMode): Promise<{
  settings: SecuritySettings;
  auditLog: SecurityAuditEntry[];
}> {
  const res = await authFetch('/api/security', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'update_settings', loggingMode }),
  });
  const data = await readJson<{
    ok?: boolean;
    error?: string;
    settings?: SecuritySettings;
    auditLog?: SecurityAuditEntry[];
  }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to update logging mode.');
  }
  return {
    settings: data?.settings || { loggingMode, updatedAt: new Date().toISOString(), updatedBy: '' },
    auditLog: data?.auditLog || [],
  };
}

export async function clearLiveTrafficLog(): Promise<{
  traffic: TrafficHit[];
  auditLog: SecurityAuditEntry[];
}> {
  const res = await authFetch('/api/security', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clear_traffic' }),
  });
  const data = await readJson<{
    ok?: boolean;
    error?: string;
    traffic?: TrafficHit[];
    auditLog?: SecurityAuditEntry[];
  }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to clear Live Traffic log.');
  }
  return {
    traffic: data?.traffic || [],
    auditLog: data?.auditLog || [],
  };
}

export async function fetchActiveSessions(): Promise<{
  d1Bound: boolean;
  sessions: ActiveSessionView[];
}> {
  const res = await authFetch('/api/security/sessions');
  const data = await readJson<{
    d1Bound?: boolean;
    sessions?: ActiveSessionView[];
    error?: string;
  }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to load active sessions.');
  }
  return {
    d1Bound: Boolean(data?.d1Bound),
    sessions: Array.isArray(data?.sessions) ? data.sessions : [],
  };
}

export async function revokeSession(sessionId: string): Promise<ActiveSessionView[]> {
  const res = await authFetch('/api/security/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'revoke_session', sessionId }),
  });
  const data = await readJson<{ sessions?: ActiveSessionView[]; error?: string }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to revoke session.');
  }
  return Array.isArray(data?.sessions) ? data.sessions : [];
}

export async function revokeUserSessions(userId: string): Promise<ActiveSessionView[]> {
  const res = await authFetch('/api/security/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'revoke_user_sessions', userId }),
  });
  const data = await readJson<{ sessions?: ActiveSessionView[]; error?: string }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to revoke user sessions.');
  }
  return Array.isArray(data?.sessions) ? data.sessions : [];
}

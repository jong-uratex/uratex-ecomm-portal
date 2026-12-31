import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Trash2,
  UserCheck,
  Webhook,
} from 'lucide-react';
import { escapeCsvCell, formatDateTime } from '../utils/portalLogic';
import {
  AuditCategory,
  AuditSeverity,
  ActiveSessionView,
  BlockedIpEntry,
  blockIpAddress,
  clearLiveTrafficLog,
  fetchActiveSessions,
  fetchSecurityOverview,
  revokeSession,
  revokeUserSessions,
  SecurityAuditEntry,
  SecurityLoggingMode,
  SecuritySettings,
  TrafficHit,
  TrafficHitType,
  unblockIpAddress,
  updateSecurityLoggingMode,
} from '../utils/securityApi';

interface SecurityViewProps {
  onNotify: (message: string) => void;
}

type SecurityTab = 'traffic' | 'audit' | 'sessions';

function formatRelativeTime(iso: string): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function hitTypeLabel(type: TrafficHitType): string {
  switch (type) {
    case 'login_success':
      return 'Login OK';
    case 'login_failed':
      return 'Failed Login';
    case 'login_blocked':
      return 'Deactivated';
    case 'login_throttled':
      return 'Locked Out';
    case 'session_revoked':
      return 'Session Revoked';
    case 'blocked_ip':
      return 'Blocked IP';
    case 'webhook_ok':
      return 'Webhook OK';
    case 'webhook_rejected':
      return 'Bad HMAC';
    default:
      return 'Admin Event';
  }
}

function renderHitBadge(type: TrafficHitType) {
  switch (type) {
    case 'login_success':
      return {
        icon: UserCheck,
        colorClass: 'text-emerald-600 bg-emerald-50 border-emerald-200',
        rowBg: 'bg-white',
      };
    case 'login_failed':
      return {
        icon: AlertTriangle,
        colorClass: 'text-amber-600 bg-amber-50 border-amber-200',
        rowBg: 'bg-sky-50/45',
      };
    case 'login_blocked':
    case 'blocked_ip':
      return {
        icon: ShieldBan,
        colorClass: 'text-rose-600 bg-rose-50 border-rose-200',
        rowBg: 'bg-rose-50/40',
      };
    case 'webhook_rejected':
      return {
        icon: ShieldAlert,
        colorClass: 'text-rose-600 bg-rose-50 border-rose-200',
        rowBg: 'bg-rose-50/40',
      };
    case 'webhook_ok':
      return {
        icon: Webhook,
        colorClass: 'text-[#0B3B8C] bg-blue-50 border-blue-200',
        rowBg: 'bg-white',
      };
    default:
      return {
        icon: ShieldCheck,
        colorClass: 'text-slate-600 bg-slate-100 border-slate-200',
        rowBg: 'bg-white',
      };
  }
}

function severityDotClass(severity: AuditSeverity): string {
  if (severity === 'critical') return 'bg-rose-500';
  if (severity === 'warning') return 'bg-amber-500';
  return 'bg-emerald-500';
}

export function SecurityView({ onNotify }: SecurityViewProps) {
  const [activeTab, setActiveTab] = useState<SecurityTab>('traffic');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [d1Bound, setD1Bound] = useState(true);

  const [traffic, setTraffic] = useState<TrafficHit[]>([]);
  const [auditLog, setAuditLog] = useState<SecurityAuditEntry[]>([]);
  const [blockedIps, setBlockedIps] = useState<BlockedIpEntry[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionView[]>([]);
  const [settings, setSettings] = useState<SecuritySettings>({
    loggingMode: 'security_only',
    updatedAt: '',
    updatedBy: 'system',
  });

  // Live Traffic controls
  const [showOptions, setShowOptions] = useState(false);
  const [hitFilter, setHitFilter] = useState<string>('all');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [expandAll, setExpandAll] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [ipFilter, setIpFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [pathFilter, setPathFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [manualBlockIp, setManualBlockIp] = useState('');
  const [manualBlockReason, setManualBlockReason] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);

  // Audit Log controls
  const [auditQuery, setAuditQuery] = useState('');
  const [auditCategory, setAuditCategory] = useState<'all' | AuditCategory>('all');
  const [auditSeverity, setAuditSeverity] = useState<'all' | AuditSeverity>('all');

  const [confirmClear, setConfirmClear] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [data, sessionRes] = await Promise.all([
        fetchSecurityOverview(),
        fetchActiveSessions().catch(() => ({ d1Bound: false, sessions: [] })),
      ]);
      setD1Bound(data.d1Bound);
      setTraffic(data.traffic);
      setAuditLog(data.auditLog);
      setBlockedIps(data.blockedIps);
      setSettings(data.settings);
      setSessions(sessionRes.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load security overview.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const handleRevokeSession = async (sessionId: string) => {
    setBusyAction(`sess:${sessionId}`);
    try {
      const updated = await revokeSession(sessionId);
      setSessions(updated);
      onNotify('Session signed out remotely.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to revoke session.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeUserSessions = async (userId: string, fullName: string) => {
    setBusyAction(`user:${userId}`);
    try {
      const updated = await revokeUserSessions(userId);
      setSessions(updated);
      onNotify(`Signed out other sessions for ${fullName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to revoke user sessions.');
    } finally {
      setBusyAction(null);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadData(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadData]);

  const blockedSet = useMemo(() => new Set(blockedIps.map((b) => b.ip)), [blockedIps]);

  const filteredTraffic = useMemo(() => {
    const ipQ = ipFilter.trim().toLowerCase();
    const actorQ = actorFilter.trim().toLowerCase();
    const pathQ = pathFilter.trim().toLowerCase();
    const countryQ = countryFilter.trim().toLowerCase();

    return traffic.filter((hit) => {
      if (hitFilter === 'logins' && hit.type !== 'login_success') return false;
      if (hitFilter === 'failed' && hit.type !== 'login_failed' && hit.type !== 'login_blocked') {
        return false;
      }
      if (hitFilter === 'blocked' && hit.type !== 'blocked_ip') return false;
      if (hitFilter === 'webhooks' && hit.type !== 'webhook_ok' && hit.type !== 'webhook_rejected') {
        return false;
      }
      if (ipQ && !hit.ip.toLowerCase().includes(ipQ)) return false;
      if (actorQ && !hit.actor.toLowerCase().includes(actorQ) && !hit.message.toLowerCase().includes(actorQ)) {
        return false;
      }
      if (pathQ && !hit.path.toLowerCase().includes(pathQ)) return false;
      if (
        countryQ &&
        !hit.country.toLowerCase().includes(countryQ) &&
        !hit.city.toLowerCase().includes(countryQ)
      ) {
        return false;
      }
      return true;
    });
  }, [traffic, hitFilter, ipFilter, actorFilter, pathFilter, countryFilter]);

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return auditLog.filter((entry) => {
      if (auditCategory !== 'all' && entry.category !== auditCategory) return false;
      if (auditSeverity !== 'all' && entry.severity !== auditSeverity) return false;
      if (!q) return true;
      return (
        entry.actor.toLowerCase().includes(q) ||
        entry.ip.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q)
      );
    });
  }, [auditLog, auditQuery, auditCategory, auditSeverity]);

  const handleBlockIp = async (ip: string, reason: string) => {
    setBusyAction(`block:${ip}`);
    try {
      const res = await blockIpAddress(ip, reason);
      setBlockedIps(res.blockedIps);
      setAuditLog(res.auditLog);
      onNotify(`Blocked IP address ${ip}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to block IP.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnblockIp = async (ip: string) => {
    setBusyAction(`unblock:${ip}`);
    try {
      const res = await unblockIpAddress(ip);
      setBlockedIps(res.blockedIps);
      setAuditLog(res.auditLog);
      onNotify(`Unblocked IP address ${ip}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to unblock IP.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangeLoggingMode = async (mode: SecurityLoggingMode) => {
    setBusyAction('settings');
    try {
      const res = await updateSecurityLoggingMode(mode);
      setSettings(res.settings);
      setAuditLog(res.auditLog);
      onNotify(
        mode === 'all'
          ? 'Traffic logging set to All requests.'
          : 'Traffic logging set to Security-related traffic only.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update logging mode.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearTraffic = async () => {
    setBusyAction('clear');
    try {
      const res = await clearLiveTrafficLog();
      setTraffic(res.traffic);
      setAuditLog(res.auditLog);
      setConfirmClear(false);
      onNotify('Cleared Live Traffic log.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to clear Live Traffic log.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportAuditCsv = () => {
    const header = ['Timestamp', 'Severity', 'Category', 'Actor', 'IP', 'Action', 'Detail'];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...filteredAudit.map((row) =>
        [row.timestamp, row.severity, row.category, row.actor, row.ip, row.action, row.detail]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `uratex-security-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${filteredAudit.length} audit log entries.`);
  };

  const toggleExpandRow = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const seeRecentForIp = (ip: string) => {
    setIpFilter(ip);
    setShowAdvanced(true);
    setHitFilter('all');
  };

  const failedCount = traffic.filter(
    (t) => t.type === 'login_failed' || t.type === 'login_blocked' || t.type === 'webhook_rejected'
  ).length;

  return (
    <div className="space-y-5">
      {/* Top Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('traffic')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'traffic'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Live Traffic <span className="text-slate-400 tabular-nums ml-1">{traffic.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'audit'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Audit Log <span className="text-slate-400 tabular-nums ml-1">{auditLog.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sessions')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'sessions'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Active Sessions <span className="text-slate-400 tabular-nums ml-1">{sessions.length}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="rounded border-slate-300 text-[#0B3B8C] focus:ring-[#0B3B8C]/20"
            />
            Auto-refresh (15s)
          </label>
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {!d1Bound && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
          Cloudflare D1 is not bound in this environment. Deploy to Cloudflare Pages with the{' '}
          <span className="font-mono font-semibold">DB</span> binding to record live traffic and firewall blocks.
        </div>
      )}

      {error && (
        <div role="alert" className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
          {error}
        </div>
      )}

      {activeTab === 'traffic' ? (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 max-w-4xl leading-relaxed">
            Live Traffic displays real-time server-logged portal activity stored in Cloudflare D1,
            including sign-ins, failed login attempts, Shopify webhook hits (valid and invalid HMAC),
            and requests blocked by your IP blocklist.
          </p>

          {/* Collapsible Live Traffic Options */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowOptions((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
            >
              <span className="text-xs font-semibold text-slate-900">
                Live Traffic Options
                <span className="ml-2 font-normal text-slate-500">
                  ({blockedIps.length} blocked IP{blockedIps.length === 1 ? '' : 's'} · {failedCount} alert
                  {failedCount === 1 ? '' : 's'})
                </span>
              </span>
              {showOptions ? (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showOptions && (
              <div className="px-4 py-4 border-t border-slate-200 bg-slate-50/60 space-y-4">
                <div className="flex flex-wrap items-center gap-6">
                  <span className="text-xs font-medium text-slate-700">Traffic logging mode:</span>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="loggingMode"
                      checked={settings.loggingMode === 'security_only'}
                      disabled={busyAction === 'settings'}
                      onChange={() => void handleChangeLoggingMode('security_only')}
                      className="text-[#0B3B8C]"
                    />
                    Security-related traffic only
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="loggingMode"
                      checked={settings.loggingMode === 'all'}
                      disabled={busyAction === 'settings'}
                      onChange={() => void handleChangeLoggingMode('all')}
                      className="text-[#0B3B8C]"
                    />
                    All security &amp; webhook traffic
                  </label>
                </div>

                {/* Manual IP Block form */}
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <p className="text-xs font-medium text-slate-700">Add IP to blocklist</p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={manualBlockIp}
                      onChange={(e) => setManualBlockIp(e.target.value)}
                      placeholder="e.g. 5.38.57.117"
                      className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg w-48"
                    />
                    <input
                      type="text"
                      value={manualBlockReason}
                      onChange={(e) => setManualBlockReason(e.target.value)}
                      placeholder="Reason (optional)"
                      className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg flex-1 min-w-[200px]"
                    />
                    <button
                      type="button"
                      disabled={!manualBlockIp.trim() || Boolean(busyAction)}
                      onClick={() => {
                        void handleBlockIp(manualBlockIp.trim(), manualBlockReason.trim());
                        setManualBlockIp('');
                        setManualBlockReason('');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-lg disabled:opacity-50"
                    >
                      Block IP
                    </button>
                  </div>
                </div>

                {blockedIps.length > 0 && (
                  <div className="border-t border-slate-200 pt-3 space-y-2">
                    <p className="text-xs font-medium text-slate-700">Active blocked IPs</p>
                    <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg">
                      {blockedIps.map((b) => (
                        <div key={b.ip} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-slate-900">{b.ip}</span>
                            <span className="text-slate-500 ml-2 truncate">{b.reason}</span>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction === `unblock:${b.ip}`}
                            onClick={() => void handleUnblockIp(b.ip)}
                            className="text-xs font-medium text-[#0B3B8C] hover:underline shrink-0"
                          >
                            Unblock
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-200 pt-3 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">
                    Retains the latest 200 live traffic events and 250 audit log entries in Cloudflare D1.
                  </span>
                  {confirmClear ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200 rounded"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'clear'}
                        onClick={() => void handleClearTraffic()}
                        className="px-2.5 py-1 text-xs font-medium text-white bg-rose-700 hover:bg-rose-800 rounded"
                      >
                        Confirm clear
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-rose-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear traffic log
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Logging mode callout bar */}
          <div className="bg-white border border-slate-200 border-l-4 border-l-[#0B3B8C] rounded-lg px-4 py-3 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">
              Traffic logging mode:{' '}
              {settings.loggingMode === 'all' ? 'All security & webhook traffic' : 'Security-related traffic only'}.
            </span>{' '}
            Login attempts, blocked IPs, and Shopify webhook activity appear below.
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="security-hit-filter" className="sr-only">
                Filter hit type
              </label>
              <select
                id="security-hit-filter"
                value={hitFilter}
                onChange={(e) => setHitFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              >
                <option value="all">All Hits</option>
                <option value="logins">Successful Logins</option>
                <option value="failed">Failed &amp; Blocked Logins</option>
                <option value="blocked">Blocked IPs</option>
                <option value="webhooks">Shopify Webhooks</option>
              </select>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showAdvanced}
                  onChange={(e) => setShowAdvanced(e.target.checked)}
                  className="rounded border-slate-300 text-[#0B3B8C] focus:ring-[#0B3B8C]/20"
                />
                Show Advanced Filters
              </label>

              {(ipFilter || actorFilter || pathFilter || countryFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setIpFilter('');
                    setActorFilter('');
                    setPathFilter('');
                    setCountryFilter('');
                  }}
                  className="text-xs font-medium text-[#0B3B8C] hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setExpandAll((prev) => !prev)}
              className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  expandAll ? 'bg-[#0B3B8C]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    expandAll ? 'translate-x-[18px]' : 'translate-x-1'
                  }`}
                />
              </span>
              Expand All Results
            </button>
          </div>

          {showAdvanced && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white border border-slate-200 rounded-lg p-3.5">
              <input
                type="text"
                value={ipFilter}
                onChange={(e) => setIpFilter(e.target.value)}
                placeholder="Filter by IP address..."
                className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
              />
              <input
                type="text"
                value={actorFilter}
                onChange={(e) => setActorFilter(e.target.value)}
                placeholder="Filter by email or actor..."
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
              <input
                type="text"
                value={pathFilter}
                onChange={(e) => setPathFilter(e.target.value)}
                placeholder="Filter by path (/api/...)..."
                className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
              />
              <input
                type="text"
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                placeholder="Filter by country / city..."
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
          )}

          {/* Traffic Feed */}
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
            {loading ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                Loading live traffic from Cloudflare D1...
              </div>
            ) : filteredTraffic.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                No traffic entries match your current filter. Sign-ins, failed logins, and verified
                Shopify webhooks will appear here automatically.
              </div>
            ) : (
              filteredTraffic.map((hit) => {
                const badge = renderHitBadge(hit.type);
                const Icon = badge.icon;
                const isBlocked = blockedSet.has(hit.ip);
                const canBlockIp = hit.ip && hit.ip !== 'unknown';
                const isExpanded = expandAll || expandedIds.has(hit.id);
                const locationLabel = [hit.city, hit.country].filter(Boolean).join(', ') || 'Direct request';

                return (
                  <div key={hit.id} className={`px-4 sm:px-5 py-4 flex gap-4 ${badge.rowBg}`}>
                    {/* Left Type Icon Column */}
                    <div className="w-20 shrink-0 flex flex-col items-center text-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => toggleExpandRow(hit.id)}
                        className={`w-11 h-11 rounded-lg border flex items-center justify-center ${badge.colorClass}`}
                        aria-label={`Toggle details for ${hit.ip}`}
                      >
                        <Icon className="w-5 h-5" />
                      </button>
                      <span className="text-[11px] font-medium text-slate-700 leading-tight">
                        Type: {hitTypeLabel(hit.type)}
                      </span>
                    </div>

                    {/* Right Details Column */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs sm:text-[13px] text-slate-800 leading-snug">
                        <span className="font-semibold text-[#0B3B8C]">{locationLabel}</span>{' '}
                        accessed{' '}
                        <span className="font-mono text-[#0B3B8C] break-all">{hit.path}</span> —{' '}
                        <span>{hit.message}</span>
                      </p>

                      <p className="text-xs text-slate-600 tabular-nums">
                        {formatDateTime(hit.timestamp)}{' '}
                        <span className="text-slate-400">({formatRelativeTime(hit.timestamp)})</span>
                      </p>

                      <p className="text-xs text-slate-700">
                        <span className="font-semibold">IP:</span>{' '}
                        <span className="font-mono">{hit.ip}</span>
                        {hit.country && (
                          <>
                            {' '}
                            <span className="font-semibold ml-2">Country:</span>{' '}
                            <span className="font-mono">{hit.country}</span>
                          </>
                        )}
                        <span className="font-semibold ml-2">HTTP:</span>{' '}
                        <span className="font-mono">{hit.method} {hit.status}</span>
                      </p>

                      {isExpanded && (
                        <div className="pt-1 space-y-0.5 text-[11px] text-slate-600 break-all">
                          {hit.userAgent && (
                            <p>
                              <span className="font-semibold text-slate-700">User-Agent:</span>{' '}
                              {hit.userAgent}
                            </p>
                          )}
                          {hit.referer && (
                            <p>
                              <span className="font-semibold text-slate-700">Referer:</span>{' '}
                              {hit.referer}
                            </p>
                          )}
                          <p>
                            <span className="font-semibold text-slate-700">Actor:</span> {hit.actor}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1.5">
                        {canBlockIp &&
                          (isBlocked ? (
                            <button
                              type="button"
                              disabled={busyAction === `unblock:${hit.ip}`}
                              onClick={() => void handleUnblockIp(hit.ip)}
                              className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-emerald-700 bg-white border border-emerald-300 rounded hover:bg-emerald-50 disabled:opacity-60"
                            >
                              UNBLOCK IP
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction === `block:${hit.ip}`}
                              onClick={() =>
                                void handleBlockIp(hit.ip, `${hitTypeLabel(hit.type)} on ${hit.path}`)
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#0B3B8C] bg-white border border-[#0B3B8C]/40 rounded hover:bg-blue-50 disabled:opacity-60"
                            >
                              BLOCK IP
                            </button>
                          ))}
                        <button
                          type="button"
                          onClick={() => seeRecentForIp(hit.ip)}
                          className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#0B3B8C] bg-white border border-[#0B3B8C]/40 rounded hover:bg-blue-50"
                        >
                          SEE RECENT TRAFFIC
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleExpandRow(hit.id)}
                          className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-900"
                        >
                          {isExpanded ? 'Hide details' : 'Details'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : activeTab === 'audit' ? (
        /* Audit Log Tab */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder="Search actor, IP, action, or detail..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
              </div>

              <select
                value={auditCategory}
                onChange={(e) => setAuditCategory(e.target.value as 'all' | AuditCategory)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                aria-label="Filter audit category"
              >
                <option value="all">All categories</option>
                <option value="auth">Auth</option>
                <option value="rbac">Users &amp; RBAC</option>
                <option value="firewall">Firewall</option>
                <option value="shopify">Shopify</option>
                <option value="security">Security</option>
              </select>

              <select
                value={auditSeverity}
                onChange={(e) => setAuditSeverity(e.target.value as 'all' | AuditSeverity)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                aria-label="Filter audit severity"
              >
                <option value="all">All severities</option>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportAuditCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-medium text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-3">Timestamp</th>
                    <th className="text-left px-3 py-3">Severity</th>
                    <th className="text-left px-3 py-3">Category</th>
                    <th className="text-left px-3 py-3">Actor / IP</th>
                    <th className="text-left px-3 py-3">Action</th>
                    <th className="text-left px-4 py-3">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        Loading audit log from Cloudflare D1...
                      </td>
                    </tr>
                  ) : filteredAudit.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        No audit entries match your current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAudit.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600 tabular-nums">
                          {formatDateTime(entry.timestamp)}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 capitalize text-slate-800 font-medium">
                            <span className={`w-2 h-2 rounded-full ${severityDotClass(entry.severity)}`} />
                            {entry.severity}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap uppercase tracking-wide text-[11px] font-semibold text-slate-600">
                          {entry.category}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <p className="font-medium text-slate-900">{entry.actor}</p>
                          <p className="text-[11px] font-mono text-slate-500">{entry.ip}</p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap font-medium text-slate-900">
                          {entry.action}
                        </td>
                        <td className="px-4 py-3 text-slate-600 min-w-[240px]">
                          {entry.detail}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {activeTab === 'sessions' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 max-w-4xl leading-relaxed">
            View every active signed-in session across the portal. Revoke individual devices or sign
            out all other sessions for a teammate immediately. Failed sign-in attempts automatically
            lock temporarily after 5 tries in 15 minutes.
          </p>
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <tr>
                    <th className="text-left px-4 py-2.5">User</th>
                    <th className="text-left px-3 py-2.5">IP &amp; Location</th>
                    <th className="text-left px-3 py-2.5">Browser / Device</th>
                    <th className="text-left px-3 py-2.5">Signed In</th>
                    <th className="text-left px-3 py-2.5">Expires</th>
                    <th className="text-right px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sessions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        No active sessions found.
                      </td>
                    </tr>
                  ) : (
                    sessions.map((sess) => (
                      <tr key={sess.sessionId} className={sess.isCurrent ? 'bg-blue-50/40' : 'bg-white'}>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-semibold text-slate-900">
                            {sess.fullName}
                            {sess.isCurrent && (
                              <span className="ml-2 text-[11px] font-medium text-[#0B3B8C]">
                                (This session)
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {sess.email} · {sess.role}
                          </p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap font-mono text-slate-700">
                          <p>{sess.ip}</p>
                          {(sess.city || sess.country) && (
                            <p className="font-sans text-[11px] text-slate-500">
                              {[sess.city, sess.country].filter(Boolean).join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-slate-600 max-w-[260px] truncate" title={sess.userAgent}>
                          {sess.userAgent || 'Browser session'}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-600 tabular-nums">
                          {formatDateTime(sess.createdAt)}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-600 tabular-nums">
                          {formatDateTime(sess.expiresAt)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              disabled={busyAction === `user:${sess.userId}`}
                              onClick={() => void handleRevokeUserSessions(sess.userId, sess.fullName)}
                              className="text-slate-600 hover:text-slate-900 font-medium disabled:opacity-50"
                            >
                              Sign out others
                            </button>
                            {!sess.isCurrent && (
                              <button
                                type="button"
                                disabled={busyAction === `sess:${sess.sessionId}`}
                                onClick={() => void handleRevokeSession(sess.sessionId)}
                                className="text-rose-700 hover:underline font-semibold disabled:opacity-50"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

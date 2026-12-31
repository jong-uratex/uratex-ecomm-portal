import { FormEvent, useEffect, useState } from 'react';
import { Database, Eye, EyeOff, KeyRound, RefreshCw, RotateCcw, Save, Trash2 } from 'lucide-react';
import { STORE_DOMAIN } from '../data/seedData';
import {
  CannedReply,
  InquiryCategory,
  ShopifyCredentialsStatus,
  ShopifyStatusResponse,
  WebhookEventSummary,
} from '../types/portal';
import { formatDateTime } from '../utils/portalLogic';
import { fetchWebhookLog, retryWebhookEvent, WebhookLogSummary } from '../utils/shopifyApi';
import { SampleDataSummary } from '../utils/storage';

interface SettingsViewProps {
  shopifyStatus: ShopifyStatusResponse | null;
  credentialsStatus: ShopifyCredentialsStatus | null;
  d1Bound: boolean;
  webhookEvents: WebhookEventSummary[];
  lastSyncedAt: string;
  isSyncing: boolean;
  cannedReplies: CannedReply[];
  onRefreshStatus: () => Promise<void>;
  onSaveCredentials: (payload: {
    storeUrl: string;
    clientId: string;
    clientSecret?: string;
    apiVersion: string;
  }) => Promise<ShopifyCredentialsStatus>;
  onGenerateToken: () => Promise<ShopifyCredentialsStatus>;
  onClearCredentials: () => Promise<ShopifyCredentialsStatus>;
  onSyncShopify: () => Promise<void>;
  onAddCannedReply: (title: string, category: InquiryCategory, body: string) => void;
  onDeleteCannedReply: (id: string) => void;
  sampleDataSummary: SampleDataSummary;
  onAddSampleData: () => void;
  onRemoveSampleData: () => void;
  onResetWorkspace: () => void;
  canManageCredentials?: boolean;
  canResetWorkspace?: boolean;
}

export function SettingsView({
  shopifyStatus,
  credentialsStatus,
  d1Bound,
  webhookEvents,
  lastSyncedAt,
  isSyncing,
  cannedReplies,
  onRefreshStatus,
  onSaveCredentials,
  onGenerateToken,
  onClearCredentials,
  onSyncShopify,
  onAddCannedReply,
  onDeleteCannedReply,
  sampleDataSummary,
  onAddSampleData,
  onRemoveSampleData,
  onResetWorkspace,
  canManageCredentials = true,
  canResetWorkspace = true,
}: SettingsViewProps) {
  const [storeUrl, setStoreUrl] = useState(credentialsStatus?.storeUrl || STORE_DOMAIN);
  const [apiVersion, setApiVersion] = useState(credentialsStatus?.apiVersion || '2025-01');
  const [clientId, setClientId] = useState(credentialsStatus?.clientId || '');
  const [clientSecret, setClientSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [isSavingCreds, setIsSavingCreds] = useState(false);
  const [isGeneratingToken, setIsGeneratingToken] = useState(false);
  const [confirmClearCreds, setConfirmClearCreds] = useState(false);
  const [credFeedback, setCredFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<InquiryCategory>('Order Tracking');
  const [body, setBody] = useState('');
  const [confirmRemoveSample, setConfirmRemoveSample] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [webhookLog, setWebhookLog] = useState<WebhookEventSummary[]>(webhookEvents);
  const [webhookSummary, setWebhookSummary] = useState<WebhookLogSummary>({
    total: webhookEvents.length,
    synced: webhookEvents.filter((e) => e.status !== 'failed').length,
    failed: webhookEvents.filter((e) => e.status === 'failed').length,
    ignored: 0,
  });
  const [webhookFilter, setWebhookFilter] = useState<'all' | 'failed' | 'synced'>('all');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [webhookFeedback, setWebhookFeedback] = useState<string | null>(null);

  const loadWebhookLog = async () => {
    try {
      const res = await fetchWebhookLog();
      if (res.events.length > 0 || res.d1Bound) {
        setWebhookLog(res.events);
        setWebhookSummary(res.summary);
      }
    } catch {
      // Keep prop fallback
    }
  };

  useEffect(() => {
    setWebhookLog(webhookEvents);
  }, [webhookEvents]);

  useEffect(() => {
    if (d1Bound) {
      void loadWebhookLog();
    }
  }, [d1Bound]);

  const handleRetryWebhook = async (id?: string) => {
    setRetryingId(id || 'all');
    setWebhookFeedback(null);
    try {
      const res = await retryWebhookEvent(id ? { id } : { retryAllFailed: true });
      setWebhookFeedback(
        `Retried ${res.retried} event(s): ${res.succeeded} synced, ${res.failed} failed.`
      );
      await loadWebhookLog();
    } catch (err) {
      setWebhookFeedback(err instanceof Error ? err.message : 'Unable to retry webhook.');
    } finally {
      setRetryingId(null);
    }
  };

  const visibleWebhookLog = webhookLog.filter((ev) => {
    if (webhookFilter === 'failed') return ev.status === 'failed';
    if (webhookFilter === 'synced') return ev.status !== 'failed';
    return true;
  });

  useEffect(() => {
    if (!credentialsStatus) return;
    setStoreUrl(credentialsStatus.storeUrl || STORE_DOMAIN);
    setApiVersion(credentialsStatus.apiVersion || '2025-01');
    setClientId(credentialsStatus.clientId || '');
  }, [credentialsStatus]);

  const hasStoredCredentials = Boolean(
    credentialsStatus?.storeUrl &&
      credentialsStatus?.clientId &&
      credentialsStatus?.hasClientSecret
  );

  const formDirty = Boolean(
    credentialsStatus &&
      (storeUrl.trim().toLowerCase() !== (credentialsStatus.storeUrl || '').toLowerCase() ||
        apiVersion.trim() !== (credentialsStatus.apiVersion || '2025-01') ||
        clientId.trim() !== (credentialsStatus.clientId || '') ||
        clientSecret.trim().length > 0)
  );

  const handleSaveCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setCredFeedback(null);
    setIsSavingCreds(true);
    try {
      const updated = await onSaveCredentials({
        storeUrl: storeUrl.trim(),
        apiVersion: apiVersion.trim(),
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || undefined,
      });
      setClientSecret('');
      setShowSecret(false);
      setCredFeedback({
        kind: 'success',
        text: updated.message || 'Shopify credentials saved.',
      });
    } catch (err) {
      setCredFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to save Shopify credentials.',
      });
    } finally {
      setIsSavingCreds(false);
    }
  };

  const handleGenerateToken = async () => {
    setCredFeedback(null);
    setIsGeneratingToken(true);
    try {
      const updated = await onGenerateToken();
      setCredFeedback({
        kind: 'success',
        text:
          updated.message ||
          `Generated and stored new access token (${updated.tokenPrefix}••••${updated.tokenLast4}).`,
      });
    } catch (err) {
      setCredFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate Shopify access token.',
      });
    } finally {
      setIsGeneratingToken(false);
    }
  };

  const handleClearCredentials = async () => {
    setCredFeedback(null);
    try {
      const updated = await onClearCredentials();
      setClientSecret('');
      setConfirmClearCreds(false);
      setCredFeedback({
        kind: 'success',
        text: updated.message || 'Stored credentials cleared.',
      });
    } catch (err) {
      setCredFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to clear stored credentials.',
      });
    }
  };

  const handleAddTemplate = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    onAddCannedReply(title.trim(), category, body.trim());
    setTitle('');
    setBody('');
  };

  const sourceLabel =
    credentialsStatus?.source === 'd1'
      ? 'Cloudflare D1 database'
      : credentialsStatus?.source === 'memory'
        ? 'Local preview server memory'
        : credentialsStatus?.source === 'env'
          ? 'Server environment variables'
          : 'Not saved yet';

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Shopify Credentials & Access Token Generator (Admin only) */}
      {canManageCredentials && (
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Shopify credentials & token generator</h2>
            <p className="text-xs text-slate-500 mt-1">
              Store <span className="font-mono">store_url</span>, <span className="font-mono">client_id</span>, and{' '}
              <span className="font-mono">client_secret</span> on the server, then generate and store an Admin API access token directly in the database.
            </p>
          </div>
          <span
            className={`text-xs font-semibold whitespace-nowrap ${
              credentialsStatus?.hasAccessToken ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {credentialsStatus?.hasAccessToken ? 'Token stored' : 'No token generated'}
          </span>
        </div>

        {/* Unboxed Status Summary Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 py-3.5 border-y border-slate-200 text-xs">
          <div>
            <p className="text-slate-500">Credential storage</p>
            <p className="font-medium text-slate-900 mt-0.5">{sourceLabel}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {credentialsStatus?.encryptionEnabled
                ? 'Encrypted at rest (AES-256-GCM)'
                : 'Add TOKEN_ENCRYPTION_KEY secret to encrypt at rest'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Stored client secret</p>
            <p className="font-mono font-medium text-slate-900 mt-0.5">
              {credentialsStatus?.hasClientSecret
                ? `••••••••${credentialsStatus.clientSecretLast4}`
                : 'Not stored'}
            </p>
            {credentialsStatus?.updatedAt && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Saved {formatDateTime(credentialsStatus.updatedAt)}
              </p>
            )}
          </div>
          <div>
            <p className="text-slate-500">Generated access token</p>
            <p className="font-mono font-medium text-slate-900 mt-0.5">
              {credentialsStatus?.hasAccessToken
                ? `${credentialsStatus.tokenPrefix}••••${credentialsStatus.tokenLast4}`
                : 'Awaiting generation'}
            </p>
            {credentialsStatus?.tokenGeneratedAt && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Generated {formatDateTime(credentialsStatus.tokenGeneratedAt)}
              </p>
            )}
            {credentialsStatus?.tokenExpiresAt && (
              <p className="text-[11px] text-slate-500">
                Expires {formatDateTime(credentialsStatus.tokenExpiresAt)}
              </p>
            )}
          </div>
          <div>
            <p className="text-slate-500">Stored refresh token</p>
            <p className="font-mono font-medium text-slate-900 mt-0.5">
              {credentialsStatus?.hasRefreshToken
                ? `${credentialsStatus.refreshTokenPrefix || ''}••••${credentialsStatus.refreshTokenLast4 || ''}`
                : 'Not generated yet'}
            </p>
            {credentialsStatus?.hasRefreshToken ? (
              <>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {credentialsStatus.refreshTokenSource === 'shopify'
                    ? 'Shopify refresh token'
                    : 'Portal refresh key (D1)'}
                </p>
                {credentialsStatus.lastRefreshedAt ? (
                  <p className="text-[11px] text-slate-500">
                    Refreshed {formatDateTime(credentialsStatus.lastRefreshedAt)}
                    {credentialsStatus.refreshCount ? ` (${credentialsStatus.refreshCount}×)` : ''}
                  </p>
                ) : credentialsStatus.refreshTokenIssuedAt ? (
                  <p className="text-[11px] text-slate-500">
                    Issued {formatDateTime(credentialsStatus.refreshTokenIssuedAt)}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Created on token generation
              </p>
            )}
          </div>
        </div>

        {credentialsStatus?.tokenScope && (
          <div className="space-y-2">
            <p className="text-xs text-slate-600">
              Granted scopes:{' '}
              <span className="font-mono text-slate-800 break-all">{credentialsStatus.tokenScope}</span>
            </p>
            {credentialsStatus.hasAccessToken &&
              !/\bread_all_orders\b/i.test(credentialsStatus.tokenScope) && (
                <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                  <p className="font-semibold">Missing <span className="font-mono">read_all_orders</span> scope — Shopify is limiting orders to the last 60 days.</p>
                  <p className="mt-1 text-[11px] text-amber-800 leading-relaxed">
                    To import your complete 2023, 2024, 2025, and 2026 order history, enable{' '}
                    <span className="font-mono font-semibold">read_all_orders</span> in your Shopify app configuration, re-install/approve the updated scope, click{' '}
                    <span className="font-semibold">Generate access token</span> below, and then run <span className="font-semibold">Sync Shopify</span>.
                  </p>
                </div>
              )}
          </div>
        )}

        <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div>
            <p className="font-medium text-slate-900">
              Automatic renewal: Daily at 11:00 PM Manila Time (15:00 UTC)
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Missed windows also auto-renew on the next Shopify request. For exact 11:00 PM daily runs, set{' '}
              <span className="font-mono text-slate-800">TOKEN_RENEW_CRON_SECRET</span> in both Cloudflare Pages and GitHub Secrets.
            </p>
          </div>
          <span className="text-[11px] font-medium text-[#0B3B8C] whitespace-nowrap tabular-nums">
            Next:{' '}
            {(() => {
              const now = new Date();
              const next = new Date(
                Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 15, 0, 0, 0)
              );
              if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
              return next.toLocaleString('en-PH', {
                timeZone: 'Asia/Manila',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              });
            })()}{' '}
            PHT
          </span>
        </div>

        <form onSubmit={(e) => void handleSaveCredentials(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="cred-store-url" className="block text-xs font-medium text-slate-700 mb-1">
                store_url <span className="text-slate-400 font-normal">(*.myshopify.com)</span>
              </label>
              <input
                id="cred-store-url"
                type="text"
                autoComplete="off"
                value={storeUrl}
                onChange={(e) => setStoreUrl(e.target.value)}
                placeholder="uratex-philippines.myshopify.com"
                required
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              />
            </div>
            <div>
              <label htmlFor="cred-api-version" className="block text-xs font-medium text-slate-700 mb-1">
                API version
              </label>
              <select
                id="cred-api-version"
                value={apiVersion}
                onChange={(e) => setApiVersion(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              >
                {Array.from(
                  new Set([
                    '2025-01',
                    '2025-04',
                    '2025-07',
                    '2025-10',
                    '2026-01',
                    '2026-04',
                    '2026-07',
                    '2026-10',
                    apiVersion,
                  ])
                )
                  .filter(Boolean)
                  .sort()
                  .reverse()
                  .map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cred-client-id" className="block text-xs font-medium text-slate-700 mb-1">
                client_id
              </label>
              <input
                id="cred-client-id"
                type="text"
                autoComplete="off"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Shopify app client ID"
                required
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              />
            </div>
            <div>
              <label htmlFor="cred-client-secret" className="block text-xs font-medium text-slate-700 mb-1">
                client_secret
              </label>
              <div className="relative">
                <input
                  id="cred-client-secret"
                  type={showSecret ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder={
                    credentialsStatus?.hasClientSecret
                      ? `Stored (••••${credentialsStatus.clientSecretLast4}) — leave blank to keep`
                      : 'Enter Shopify client secret'
                  }
                  required={!credentialsStatus?.hasClientSecret}
                  className="w-full pl-3 pr-10 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((prev) => !prev)}
                  aria-label={showSecret ? 'Hide client secret' : 'Show client secret'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {credFeedback && (
            <div
              role={credFeedback.kind === 'error' ? 'alert' : 'status'}
              className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                credFeedback.kind === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {credFeedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={isSavingCreds}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingCreds ? 'Saving...' : 'Save credentials'}
              </button>
              <button
                type="button"
                disabled={!hasStoredCredentials || isGeneratingToken || formDirty}
                onClick={() => void handleGenerateToken()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] disabled:opacity-50 whitespace-nowrap"
              >
                <KeyRound className={`w-3.5 h-3.5 ${isGeneratingToken ? 'animate-pulse' : ''}`} />
                {isGeneratingToken ? 'Generating token...' : 'Generate access token'}
              </button>
            </div>

            {(credentialsStatus?.source === 'd1' || credentialsStatus?.source === 'memory') && (
              <div>
                {confirmClearCreds ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleClearCredentials()}
                      className="px-2.5 py-1.5 text-xs font-medium text-white bg-rose-700 rounded-md hover:bg-rose-800"
                    >
                      Confirm clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearCreds(false)}
                      className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearCreds(true)}
                    className="text-xs font-medium text-rose-700 hover:underline"
                  >
                    Clear stored credentials
                  </button>
                )}
              </div>
            )}
          </div>

          {formDirty && (
            <p className="text-[11px] text-amber-700">
              Save your updated credentials first before generating a token.
            </p>
          )}
          <p className="text-[11px] text-slate-500">
            Tokens are requested server-side from <span className="font-mono">https://&lt;store_url&gt;/admin/oauth/access_token</span> using{' '}
            <span className="font-mono">grant_type=client_credentials</span>. Raw secrets and tokens are never returned to the browser.
          </p>
        </form>
      </section>
      )}

      {/* Shopify Store Integration Card */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Shopify Admin API connection</h2>
            <p className="text-sm text-slate-600 mt-1">
              Storefront: <span className="font-mono text-slate-900">{shopifyStatus?.storeDomain || STORE_DOMAIN}</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">
              API version {shopifyStatus?.apiVersion || '2025-01'} · Last checked {formatDateTime(lastSyncedAt)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefreshStatus()}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              Test connection
            </button>
            <button
              type="button"
              onClick={() => void onSyncShopify()}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              Sync store now
            </button>
          </div>
        </div>

        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1.5">
          <p className="font-semibold text-slate-900">
            Status:{' '}
            <span className={shopifyStatus?.connected ? 'text-emerald-700' : 'text-amber-700'}>
              {shopifyStatus?.connected ? 'Connected (Live Shopify Admin API)' : 'Workspace Mode (Token not yet configured)'}
            </span>
          </p>
          <p>{shopifyStatus?.message || 'Ready to connect via server-side proxy endpoints.'}</p>
          <p className="text-slate-500 pt-1">
            Generated tokens stored in Cloudflare D1 automatically power order sync, inventory updates, fulfillments, and refunds. Server secrets (<span className="font-mono">SHOPIFY_WEBHOOK_SECRET</span>, <span className="font-mono">TOKEN_ENCRYPTION_KEY</span>) remain in Cloudflare Pages Secrets.
          </p>
        </div>
      </section>

      {/* Cloudflare D1 & Shopify Webhooks */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Cloudflare D1 database & webhooks</h2>
            <p className="text-xs text-slate-500 mt-1">
              Shared cross-device persistence and real-time order/tracking event ingestion
            </p>
          </div>
          <span className={`text-xs font-semibold whitespace-nowrap ${d1Bound ? 'text-emerald-700' : 'text-amber-700'}`}>
            {d1Bound ? 'Cloudflare D1 connected' : 'Local browser fallback'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <p className="font-semibold text-slate-900">Webhook receiver endpoint</p>
            <p className="font-mono text-slate-700 break-all">POST /api/shopify/webhooks</p>
            <p className="text-slate-500">
              HMAC verification:{' '}
              <span className={shopifyStatus?.webhookSecretConfigured ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                {shopifyStatus?.webhookSecretConfigured ? 'Secret configured' : 'Awaiting SHOPIFY_WEBHOOK_SECRET'}
              </span>
            </p>
          </div>
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <p className="font-semibold text-slate-900">D1 database binding</p>
            <p className="font-mono text-slate-700">DB (uratex-ecomm-db)</p>
            <p className="text-slate-500">
              Schema migration: <span className="font-mono">migrations/0001_init.sql</span>
            </p>
          </div>
        </div>

        {webhookSummary.failed > 0 && (
          <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-rose-800">
            <span>
              <strong>{webhookSummary.failed}</strong> webhook event
              {webhookSummary.failed === 1 ? '' : 's'} failed to sync into Cloudflare D1 tables.
            </span>
            {canManageCredentials && (
              <button
                type="button"
                disabled={retryingId === 'all'}
                onClick={() => void handleRetryWebhook()}
                className="px-3 py-1.5 font-semibold text-white bg-rose-700 rounded-md hover:bg-rose-800 disabled:opacity-60"
              >
                {retryingId === 'all' ? 'Retrying...' : 'Retry all failed'}
              </button>
            )}
          </div>
        )}

        {webhookFeedback && (
          <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            {webhookFeedback}
          </p>
        )}

        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              Webhook delivery &amp; retry log ({webhookSummary.synced} synced · {webhookSummary.failed} failed)
            </span>
            <div className="flex items-center gap-2">
              {(['all', 'failed', 'synced'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setWebhookFilter(tab)}
                  className={`px-2 py-1 rounded text-[11px] font-medium capitalize ${
                    webhookFilter === tab
                      ? 'bg-white border border-slate-200 text-slate-900'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
              {d1Bound && (
                <button
                  type="button"
                  onClick={() => void loadWebhookLog()}
                  className="p-1 text-slate-500 hover:text-slate-800"
                  aria-label="Refresh webhook log"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          {visibleWebhookLog.length === 0 ? (
            <p className="px-4 py-4 text-xs text-slate-500">
              {webhookFilter === 'failed'
                ? 'No failed webhook events.'
                : 'No webhook events logged yet. Point Shopify order/fulfillment webhooks to https://<your-pages-domain>/api/shopify/webhooks.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {visibleWebhookLog.map((ev) => (
                <div key={ev.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold capitalize ${
                          ev.status === 'failed' ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {ev.status || 'synced'}
                      </span>
                      <span className="font-mono font-semibold text-slate-900">{ev.topic}</span>
                      {ev.orderRef && <span className="text-slate-500">Order {ev.orderRef}</span>}
                      {Boolean(ev.retryCount && ev.retryCount > 0) && (
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          Retries: {ev.retryCount}
                        </span>
                      )}
                    </div>
                    {ev.errorMessage && (
                      <p className="text-[11px] text-rose-700">{ev.errorMessage}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {ev.status === 'failed' && canManageCredentials && (
                      <button
                        type="button"
                        disabled={retryingId === ev.id}
                        onClick={() => void handleRetryWebhook(ev.id)}
                        className="font-semibold text-[#0B3B8C] hover:underline disabled:opacity-50"
                      >
                        {retryingId === ev.id ? 'Retrying...' : 'Retry'}
                      </button>
                    )}
                    <span className="text-slate-500 whitespace-nowrap">
                      {formatDateTime(ev.receivedAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Canned Reply Templates */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Canned reply templates</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Reusable response macros available inside the Inquiry Ticketing System
          </p>
        </div>
        <div className="divide-y divide-slate-100">
          {cannedReplies.map((tpl) => (
            <div key={tpl.id} className="px-6 py-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {tpl.title} <span className="text-xs font-normal text-slate-500">· {tpl.category}</span>
                </p>
                <p className="text-xs text-slate-600 mt-1">{tpl.body}</p>
              </div>
              <button
                type="button"
                onClick={() => onDeleteCannedReply(tpl.id)}
                aria-label={`Delete template ${tpl.title}`}
                className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        <form onSubmit={handleAddTemplate} className="p-6 bg-slate-50 border-t border-slate-200 space-y-3">
          <h3 className="text-xs font-semibold text-slate-700">Add new response template</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="tpl-title" className="sr-only">Template title</label>
              <input
                id="tpl-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Template title (e.g. Gate Pass Reminder)"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="tpl-cat" className="sr-only">Template category</label>
              <select
                id="tpl-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as InquiryCategory)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                <option value="Order Tracking">Order Tracking</option>
                <option value="Delivery Reschedule">Delivery Reschedule</option>
                <option value="Return / Exchange">Return / Exchange</option>
                <option value="Warranty Claim">Warranty Claim</option>
                <option value="Product Advice">Product Advice</option>
                <option value="Billing / Refund">Billing / Refund</option>
              </select>
            </div>
          </div>
          <label htmlFor="tpl-body" className="sr-only">Template message text</label>
          <textarea
            id="tpl-body"
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write the standard response text..."
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            Save template
          </button>
        </form>
      </section>

      {/* Workspace Data Management (Admin only) */}
      {canResetWorkspace && (
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">Sample & workspace data</h2>
            <p className="text-xs text-slate-500">
              {sampleDataSummary.total > 0
                ? `${sampleDataSummary.orders} sample orders, ${sampleDataSummary.inquiries} tickets, ${sampleDataSummary.inventory} SKUs, and ${sampleDataSummary.rmaClaims} RMA claims currently loaded. Live Shopify orders and custom records are never removed.`
                : 'No sample data is currently loaded. Add sample Uratex records anytime for training or testing.'}
            </p>
          </div>
          <span
            className={`text-xs font-semibold whitespace-nowrap ${
              sampleDataSummary.total > 0 ? 'text-[#0B3B8C]' : 'text-slate-500'
            }`}
          >
            {sampleDataSummary.total > 0
              ? `${sampleDataSummary.total} sample records`
              : 'Sample data cleared'}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={sampleDataSummary.missing === 0}
              onClick={() => {
                setConfirmRemoveSample(false);
                onAddSampleData();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              {sampleDataSummary.missing === 0 ? 'All sample data loaded' : 'Add sample data'}
            </button>

            {confirmRemoveSample ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onRemoveSampleData();
                    setConfirmRemoveSample(false);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800 whitespace-nowrap"
                >
                  Confirm remove
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRemoveSample(false)}
                  className="px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={sampleDataSummary.total === 0}
                onClick={() => {
                  setConfirmReset(false);
                  setConfirmRemoveSample(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove sample data
              </button>
            )}
          </div>

          {confirmReset ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onResetWorkspace();
                  setConfirmReset(false);
                }}
                className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                Confirm reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmRemoveSample(false);
                setConfirmReset(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset demo data
            </button>
          )}
        </div>
      </section>
      )}
    </div>
  );
}

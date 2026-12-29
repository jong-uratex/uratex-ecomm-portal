import { FormEvent, useState } from 'react';
import { RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { STORE_DOMAIN } from '../data/seedData';
import { CannedReply, InquiryCategory, ShopifyStatusResponse } from '../types/portal';
import { formatDateTime } from '../utils/portalLogic';

interface SettingsViewProps {
  shopifyStatus: ShopifyStatusResponse | null;
  lastSyncedAt: string;
  isSyncing: boolean;
  cannedReplies: CannedReply[];
  onRefreshStatus: () => Promise<void>;
  onSyncShopify: () => Promise<void>;
  onAddCannedReply: (title: string, category: InquiryCategory, body: string) => void;
  onDeleteCannedReply: (id: string) => void;
  onResetWorkspace: () => void;
}

export function SettingsView({
  shopifyStatus,
  lastSyncedAt,
  isSyncing,
  cannedReplies,
  onRefreshStatus,
  onSyncShopify,
  onAddCannedReply,
  onDeleteCannedReply,
  onResetWorkspace,
}: SettingsViewProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<InquiryCategory>('Order Tracking');
  const [body, setBody] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const handleAddTemplate = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    onAddCannedReply(title.trim(), category, body.trim());
    setTitle('');
    setBody('');
  };

  return (
    <div className="space-y-6 max-w-4xl">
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
            To enable live bi-directional sync with <span className="font-mono">{STORE_DOMAIN}</span>, set{' '}
            <span className="font-mono">SHOPIFY_ADMIN_ACCESS_TOKEN</span> in Cloudflare Pages Secrets (or server environment Secrets). All credentials stay strictly server-side.
          </p>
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

      {/* Workspace Data Management */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Reset local workspace data</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Restore sample Uratex Philippines orders, tickets, and inventory counts stored in this browser.
          </p>
        </div>
        {confirmReset ? (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onResetWorkspace();
                setConfirmReset(false);
              }}
              className="px-3.5 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800"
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
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 border border-rose-200 bg-rose-50 hover:bg-rose-100 rounded-lg whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset demo data
          </button>
        )}
      </section>
    </div>
  );
}

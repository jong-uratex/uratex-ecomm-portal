import { FormEvent, useMemo, useState } from 'react';
import { Download, Plus, Search, X } from 'lucide-react';
import { CS_AGENTS } from '../data/seedData';
import { Order, RmaClaim, RmaStatus, RmaType } from '../types/portal';
import {
  buildCsvDocument,
  formatDateTime,
  formatShortDate,
  triggerCsvDownload,
} from '../utils/portalLogic';
import { RmaStatusLabel } from './StatusText';

interface RmaViewProps {
  rmaClaims: RmaClaim[];
  orders: Order[];
  onCreateRma: (draft: {
    orderId: string;
    sku: string;
    productName: string;
    customerName: string;
    customerEmail: string;
    type: RmaType;
    reason: string;
    pickupDate?: string;
    assignee: string;
  }) => void;
  onUpdateRma: (
    rmaId: string,
    updates: Partial<Pick<RmaClaim, 'status' | 'pickupDate' | 'replacementTracking' | 'resolutionNotes' | 'assignee'>>
  ) => void;
  onCreateReplacementOrder?: (rma: RmaClaim) => void;
  canCreateReplacement?: boolean;
  onOpenOrder: (orderId: string) => void;
}

const RMA_TABS: Array<RmaStatus | 'All'> = [
  'All',
  'Requested',
  'Inspection',
  'Approved',
  'Replacement Dispatched',
  'Completed',
  'Denied',
];

const NEXT_STAGE: Partial<Record<RmaStatus, RmaStatus>> = {
  Requested: 'Inspection',
  Inspection: 'Approved',
  Approved: 'Replacement Dispatched',
  'Replacement Dispatched': 'Completed',
};

export function RmaView({
  rmaClaims,
  orders,
  onCreateRma,
  onUpdateRma,
  onCreateReplacementOrder,
  canCreateReplacement = false,
  onOpenOrder,
}: RmaViewProps) {
  const [statusFilter, setStatusFilter] = useState<RmaStatus | 'All'>('All');
  const [typeFilter, setTypeFilter] = useState<RmaType | 'All'>('All');
  const [query, setQuery] = useState('');
  const [selectedRmaId, setSelectedRmaId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rmaClaims.filter((rma) => {
      if (statusFilter !== 'All' && rma.status !== statusFilter) return false;
      if (typeFilter !== 'All' && rma.type !== typeFilter) return false;
      if (!q) return true;
      return (
        rma.id.toLowerCase().includes(q) ||
        rma.orderId.toLowerCase().includes(q) ||
        rma.customerName.toLowerCase().includes(q) ||
        rma.sku.toLowerCase().includes(q) ||
        rma.productName.toLowerCase().includes(q) ||
        rma.reason.toLowerCase().includes(q)
      );
    });
  }, [rmaClaims, statusFilter, typeFilter, query]);

  const selectedRma = useMemo(
    () => rmaClaims.find((r) => r.id === selectedRmaId) || null,
    [rmaClaims, selectedRmaId]
  );

  const handleExport = () => {
    const csv = buildCsvDocument(
      ['RMA ID', 'Order ID', 'Customer', 'SKU', 'Product', 'Type', 'Status', 'Pickup Date', 'Replacement Tracking', 'Assignee', 'Updated'],
      filtered.map((r) => [
        r.id,
        r.orderId,
        r.customerName,
        r.sku,
        r.productName,
        r.type,
        r.status,
        r.pickupDate || '',
        r.replacementTracking || '',
        r.assignee,
        formatShortDate(r.updatedAt),
      ])
    );
    triggerCsvDownload(`uratex-rma-tracker-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {RMA_TABS.map((tab) => {
            const count = tab === 'All' ? rmaClaims.length : rmaClaims.filter((r) => r.status === tab).length;
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab} <span className="text-slate-400 tabular-nums ml-1">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Log RMA claim
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="rma-search" className="sr-only">
            Search RMA claims
          </label>
          <input
            id="rma-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search RMA ID, order ID, customer, or SKU..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          />
        </div>
        <label htmlFor="rma-type-filter" className="sr-only">
          Filter by claim type
        </label>
        <select
          id="rma-type-filter"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as RmaType | 'All')}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="All">All claim types</option>
          <option value="10-Year Warranty">10-Year Warranty</option>
          <option value="Return">Return</option>
          <option value="Size Exchange">Size Exchange</option>
          <option value="Transit Defect">Transit Defect</option>
        </select>
      </div>

      {/* RMA Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="text-left px-5 py-3">RMA / Order</th>
                <th className="text-left px-3 py-3">Customer</th>
                <th className="text-left px-3 py-3">Product & SKU</th>
                <th className="text-left px-3 py-3">Claim Type</th>
                <th className="text-left px-3 py-3">Status</th>
                <th className="text-left px-3 py-3">Pickup / Tracking</th>
                <th className="text-right px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                    No RMA claims match the active filters.
                  </td>
                </tr>
              ) : (
                filtered.map((rma) => (
                  <tr key={rma.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedRmaId(rma.id)}
                        className="font-mono text-xs font-semibold text-[#0B3B8C] hover:underline"
                      >
                        {rma.id}
                      </button>
                      <div className="text-xs text-slate-500 font-mono">
                        <button
                          type="button"
                          onClick={() => onOpenOrder(rma.orderId)}
                          className="hover:underline"
                        >
                          {rma.orderId}
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <p className="font-medium text-slate-900">{rma.customerName}</p>
                      <p className="text-xs text-slate-500">{rma.assignee}</p>
                    </td>
                    <td className="px-3 py-3 max-w-[240px]">
                      <p className="text-xs text-slate-800 truncate">{rma.productName}</p>
                      <p className="text-xs font-mono text-slate-500">{rma.sku}</p>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-700 font-medium">
                      {rma.type}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <RmaStatusLabel status={rma.status} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-600">
                      <p>{rma.pickupDate ? `Pickup ${rma.pickupDate}` : 'Pickup TBD'}</p>
                      {rma.replacementTracking && (
                        <p className="font-mono text-slate-500">{rma.replacementTracking}</p>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedRmaId(rma.id)}
                        className="text-xs font-medium text-[#0B3B8C] hover:underline"
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedRma && (
        <RmaDetailDrawer
          rma={selectedRma}
          onClose={() => setSelectedRmaId(null)}
          onUpdate={(updates) => onUpdateRma(selectedRma.id, updates)}
          onCreateReplacementOrder={onCreateReplacementOrder}
          canCreateReplacement={canCreateReplacement}
          onOpenOrder={onOpenOrder}
        />
      )}

      {showCreateModal && (
        <CreateRmaModal
          orders={orders}
          onClose={() => setShowCreateModal(false)}
          onCreate={(draft) => {
            onCreateRma(draft);
            setShowCreateModal(false);
          }}
        />
      )}
    </div>
  );
}

function RmaDetailDrawer({
  rma,
  onClose,
  onUpdate,
  onCreateReplacementOrder,
  canCreateReplacement,
  onOpenOrder,
}: {
  rma: RmaClaim;
  onClose: () => void;
  onUpdate: (
    updates: Partial<Pick<RmaClaim, 'status' | 'pickupDate' | 'replacementTracking' | 'resolutionNotes' | 'assignee'>>
  ) => void;
  onCreateReplacementOrder?: (rma: RmaClaim) => void;
  canCreateReplacement: boolean;
  onOpenOrder: (orderId: string) => void;
}) {
  const [status, setStatus] = useState<RmaStatus>(rma.status);
  const [pickupDate, setPickupDate] = useState(rma.pickupDate || '');
  const [replacementTracking, setReplacementTracking] = useState(rma.replacementTracking || '');
  const [resolutionNotes, setResolutionNotes] = useState(rma.resolutionNotes);
  const [assignee, setAssignee] = useState(rma.assignee);

  const nextStage = NEXT_STAGE[rma.status];

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    onUpdate({
      status,
      pickupDate: pickupDate.trim() || undefined,
      replacementTracking: replacementTracking.trim() || undefined,
      resolutionNotes: resolutionNotes.trim(),
      assignee,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35" role="dialog" aria-modal="true" aria-label={`RMA ${rma.id} details`}>
      <button type="button" onClick={onClose} className="flex-1 cursor-default" aria-label="Close RMA drawer backdrop" />
      <div className="w-full max-w-lg bg-white h-full overflow-y-auto border-l border-slate-200 shadow-2xl flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 sticky top-0 bg-white z-10">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 font-mono">{rma.id}</h2>
              <span className="text-slate-300">·</span>
              <RmaStatusLabel status={rma.status} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Order{' '}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrder(rma.orderId);
                }}
                className="font-mono text-[#0B3B8C] hover:underline"
              >
                {rma.orderId}
              </button>{' '}
              · Opened {formatDateTime(rma.createdAt)}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close RMA drawer" className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 flex-1">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-slate-500">Claim overview</p>
            <p className="text-sm font-semibold text-slate-900">{rma.customerName}</p>
            <p className="text-xs text-slate-600">{rma.customerEmail} · {rma.type}</p>
            <p className="text-xs text-slate-800 mt-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
              {rma.reason}
            </p>
          </div>

          {nextStage && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  setStatus(nextStage);
                  onUpdate({ status: nextStage });
                }}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg"
              >
                Advance to {nextStage}
              </button>
              {rma.status === 'Approved' && !rma.replacementOrderId && canCreateReplacement && onCreateReplacementOrder && (
                <button
                  type="button"
                  onClick={() => onCreateReplacementOrder(rma)}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  Create replacement order (₱0)
                </button>
              )}
              {rma.replacementOrderId && (
                <button
                  type="button"
                  onClick={() => onOpenOrder(rma.replacementOrderId!)}
                  className="px-3 py-2 text-xs font-medium text-[#0B3B8C] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                >
                  Open replacement {rma.replacementOrderId}
                </button>
              )}
              {rma.status !== 'Denied' && (
                <button
                  type="button"
                  onClick={() => {
                    setStatus('Denied');
                    onUpdate({ status: 'Denied' });
                  }}
                  className="px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg"
                >
                  Deny claim
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4 border-t border-slate-200 pt-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="rma-status" className="block text-xs font-medium text-slate-600 mb-1">
                  Workflow status
                </label>
                <select
                  id="rma-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as RmaStatus)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  <option value="Requested">Requested</option>
                  <option value="Inspection">Inspection</option>
                  <option value="Approved">Approved</option>
                  <option value="Replacement Dispatched">Replacement Dispatched</option>
                  <option value="Completed">Completed</option>
                  <option value="Denied">Denied</option>
                </select>
              </div>
              <div>
                <label htmlFor="rma-assignee" className="block text-xs font-medium text-slate-600 mb-1">
                  Assigned CS agent
                </label>
                <select
                  id="rma-assignee"
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  {CS_AGENTS.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rma-pickup" className="block text-xs font-medium text-slate-600 mb-1">
                  Pickup / inspection date
                </label>
                <input
                  id="rma-pickup"
                  type="date"
                  value={pickupDate}
                  onChange={(e) => setPickupDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="rma-tracking" className="block text-xs font-medium text-slate-600 mb-1">
                  Replacement tracking #
                </label>
                <input
                  id="rma-tracking"
                  type="text"
                  value={replacementTracking}
                  onChange={(e) => setReplacementTracking(e.target.value)}
                  placeholder="e.g. URXF-DVO-1094"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="rma-notes" className="block text-xs font-medium text-slate-600 mb-1">
                QA & resolution notes
              </label>
              <textarea
                id="rma-notes"
                rows={3}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              Save RMA updates
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function CreateRmaModal({
  orders,
  onClose,
  onCreate,
}: {
  orders: Order[];
  onClose: () => void;
  onCreate: RmaViewProps['onCreateRma'];
}) {
  const defaultOrder = orders[0];
  const [orderId, setOrderId] = useState(defaultOrder?.id || '#URX-10482');
  const [type, setType] = useState<RmaType>('10-Year Warranty');
  const [reason, setReason] = useState('');
  const [pickupDate, setPickupDate] = useState('');
  const [assignee, setAssignee] = useState<string>(CS_AGENTS[0]);

  const linkedOrder = orders.find((o) => o.id === orderId) || defaultOrder;
  const primaryItem = linkedOrder?.items[0];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!linkedOrder || !reason.trim()) return;
    onCreate({
      orderId: linkedOrder.id,
      sku: primaryItem?.sku || 'URX-SKU',
      productName: primaryItem ? `${primaryItem.name} (${primaryItem.variant})` : 'Uratex Product',
      customerName: linkedOrder.customerName,
      customerEmail: linkedOrder.customerEmail,
      type,
      reason: reason.trim(),
      pickupDate: pickupDate || undefined,
      assignee,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Log RMA claim">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Log return, exchange, or warranty claim</h2>
          <button type="button" onClick={onClose} aria-label="Close modal" className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-rma-order" className="block text-xs font-medium text-slate-600 mb-1">Linked order</label>
              <select
                id="new-rma-order"
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg font-mono"
              >
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} — {o.customerName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-rma-type" className="block text-xs font-medium text-slate-600 mb-1">Claim type</label>
              <select
                id="new-rma-type"
                value={type}
                onChange={(e) => setType(e.target.value as RmaType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                <option value="10-Year Warranty">10-Year Warranty</option>
                <option value="Return">Return</option>
                <option value="Size Exchange">Size Exchange</option>
                <option value="Transit Defect">Transit Defect</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-rma-pickup" className="block text-xs font-medium text-slate-600 mb-1">Preferred pickup date</label>
              <input
                id="new-rma-pickup"
                type="date"
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="new-rma-assignee" className="block text-xs font-medium text-slate-600 mb-1">Assign CS agent</label>
              <select
                id="new-rma-assignee"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                {CS_AGENTS.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
          </div>
          {primaryItem && (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg">
              Item: <span className="font-medium text-slate-900">{primaryItem.name}</span> ({primaryItem.sku})
            </p>
          )}
          <div>
            <label htmlFor="new-rma-reason" className="block text-xs font-medium text-slate-600 mb-1">Customer reason / defect summary *</label>
            <textarea
              id="new-rma-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder="Describe warranty inspection issue, seal condition, or exchange size..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg">
              Create RMA claim
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { FormEvent, useMemo, useState } from 'react';
import { Download, ExternalLink, Plus, Search, Truck, X } from 'lucide-react';
import { COURIERS, CS_AGENTS } from '../data/seedData';
import { DeliveryRegion, Order, OrderStatus } from '../types/portal';
import {
  buildCsvDocument,
  buildDispatchManifestRows,
  calculateRefundSummary,
  filterOrders,
  formatDateTime,
  formatPhp,
  formatShortDate,
  triggerCsvDownload,
} from '../utils/portalLogic';
import { OrderStatusLabel } from './StatusText';

interface OrdersViewProps {
  orders: Order[];
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string | null) => void;
  onUpdateOrder: (
    orderId: string,
    updates: Partial<Pick<Order, 'status' | 'courier' | 'trackingNumber' | 'trackingUrl' | 'shippingAddress' | 'eta'>>
  ) => Promise<void>;
  onBulkUpdateOrders: (
    orderIds: string[],
    updates: Partial<Pick<Order, 'status' | 'courier'>>
  ) => void;
  onFulfillOrder: (
    orderId: string,
    payload: { courier: string; trackingNumber: string; trackingUrl?: string; notifyCustomer: boolean }
  ) => Promise<void>;
  onRefundOrder: (
    orderId: string,
    payload: { amountPhp: number; reason: string; restock: boolean }
  ) => Promise<void>;
  onAddOrderNote: (orderId: string, author: string, body: string) => void;
  onCancelOrder: (orderId: string, reason: string, restock: boolean) => Promise<void>;
  onCreateOrder: (draft: {
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    shippingAddress: string;
    city: string;
    region: DeliveryRegion;
    productName: string;
    sku: string;
    quantity: number;
    unitPricePhp: number;
    paymentMethod: string;
  }) => void;
}

const STATUS_TABS: Array<OrderStatus | 'All'> = [
  'All',
  'Pending',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
  'Returned',
];

function safeTrackingHref(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function OrdersView({
  orders,
  selectedOrderId,
  onSelectOrder,
  onUpdateOrder,
  onBulkUpdateOrders,
  onFulfillOrder,
  onRefundOrder,
  onAddOrderNote,
  onCancelOrder,
  onCreateOrder,
}: OrdersViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'All'>('All');
  const [regionFilter, setRegionFilter] = useState<DeliveryRegion | 'All'>('All');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCourier, setBulkCourier] = useState<string>(COURIERS[0]);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;

  const filtered = useMemo(
    () => filterOrders(orders, query, statusFilter, regionFilter),
    [orders, query, statusFilter, regionFilter]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleOrders = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const allVisibleSelected =
    visibleOrders.length > 0 && visibleOrders.every((o) => selectedIds.includes(o.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleOrders.map((o) => o.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleOrders.map((o) => o.id)])));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleExport = () => {
    const csv = buildCsvDocument(
      ['Order ID', 'Shopify ID', 'Customer', 'Email', 'Date', 'Region', 'City', 'Courier', 'Tracking', 'Status', 'Payment', 'Refunded (PHP)', 'Total (PHP)'],
      filtered.map((o) => [
        o.id,
        o.shopifyOrderId,
        o.customerName,
        o.customerEmail,
        formatShortDate(o.createdAt),
        o.region,
        o.city,
        o.courier,
        o.trackingNumber,
        o.status,
        o.paymentStatus,
        o.refundedPhp || 0,
        o.totalPhp,
      ])
    );
    triggerCsvDownload(`uratex-orders-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleExportManifest = (subset: Order[]) => {
    const csv = buildCsvDocument(
      ['Order ID', 'Courier', 'Tracking #', 'Recipient', 'Phone', 'Delivery Address', 'Region', 'Items', 'Status', 'COD Due (PHP)', 'ETA Window'],
      buildDispatchManifestRows(subset)
    );
    triggerCsvDownload(`uratex-dispatch-manifest-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const selectedOrderObjects = orders.filter((o) => selectedIds.includes(o.id));

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {STATUS_TABS.map((tab) => {
            const count =
              tab === 'All' ? orders.length : orders.filter((o) => o.status === tab).length;
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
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
            onClick={() => handleExportManifest(selectedOrderObjects.length > 0 ? selectedOrderObjects : filtered)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Truck className="w-3.5 h-3.5" />
            Dispatch manifest
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New order
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#0B3B8C]/5 border border-[#0B3B8C]/20 rounded-lg">
          <div className="flex items-center gap-3 text-xs font-medium text-slate-800">
            <span className="font-mono font-semibold text-[#0B3B8C]">{selectedIds.length}</span> selected
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-slate-500 hover:text-slate-800 underline"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onBulkUpdateOrders(selectedIds, { status: 'Processing' });
                setSelectedIds([]);
              }}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Mark Processing
            </button>
            <button
              type="button"
              onClick={() => {
                onBulkUpdateOrders(selectedIds, { status: 'Shipped' });
                setSelectedIds([]);
              }}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Mark Shipped
            </button>
            <div className="flex items-center gap-1.5">
              <label htmlFor="bulk-courier" className="sr-only">
                Assign courier to selected orders
              </label>
              <select
                id="bulk-courier"
                value={bulkCourier}
                onChange={(e) => setBulkCourier(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                {COURIERS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  onBulkUpdateOrders(selectedIds, { courier: bulkCourier });
                  setSelectedIds([]);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#0B3B8C] rounded-md hover:bg-[#082B66]"
              >
                Assign courier
              </button>
            </div>
            <button
              type="button"
              onClick={() => handleExportManifest(selectedOrderObjects)}
              className="px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
            >
              Export selected manifest
            </button>
          </div>
        </div>
      )}

      {/* Search & Region Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="order-search-input" className="sr-only">
            Search orders by ID, customer name, or tracking number
          </label>
          <input
            id="order-search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by Order ID (#URX-10482), customer name, SKU, or tracking number..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          />
        </div>
        <label htmlFor="order-region-select" className="sr-only">
          Filter by delivery region
        </label>
        <select
          id="order-region-select"
          value={regionFilter}
          onChange={(e) => setRegionFilter(e.target.value as DeliveryRegion | 'All')}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
        >
          <option value="All">All regions</option>
          <option value="Metro Manila">Metro Manila</option>
          <option value="Luzon">Luzon</option>
          <option value="Visayas">Visayas</option>
          <option value="Mindanao">Mindanao</option>
        </select>
      </div>

      {/* Orders Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="w-10 pl-4 pr-2 py-3 text-left">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all visible orders"
                    className="rounded border-slate-300 text-[#0B3B8C]"
                  />
                </th>
                <th className="text-left px-3 py-3">Order ID</th>
                <th className="text-left px-3 py-3">Customer</th>
                <th className="text-left px-3 py-3">Items</th>
                <th className="text-left px-3 py-3">Logistics</th>
                <th className="text-left px-3 py-3">Status</th>
                <th className="text-right px-4 py-3">Total</th>
                <th className="text-right px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">
                    No orders match your current search or filter.
                  </td>
                </tr>
              ) : (
                visibleOrders.map((order) => {
                  const checked = selectedIds.includes(order.id);
                  const refunded = Number(order.refundedPhp || 0);
                  return (
                    <tr
                      key={order.id}
                      className={`hover:bg-slate-50 transition-colors ${checked ? 'bg-[#0B3B8C]/[0.03]' : ''}`}
                    >
                      <td className="pl-4 pr-2 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectOne(order.id)}
                          aria-label={`Select order ${order.id}`}
                          className="rounded border-slate-300 text-[#0B3B8C]"
                        />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectOrder(order.id)}
                          className="font-mono text-xs font-semibold text-[#0B3B8C] hover:underline"
                        >
                          {order.id}
                        </button>
                        <div className="text-xs text-slate-500">{formatShortDate(order.createdAt)}</div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{order.customerName}</p>
                        <p className="text-xs text-slate-500">
                          {order.city} · {order.region}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-xs text-slate-800 max-w-[220px] truncate">
                          {order.items[0]?.name || '—'}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {order.items.reduce((sum, i) => sum + i.quantity, 0)} unit(s) · {order.paymentMethod}
                        </p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="text-xs text-slate-800">{order.courier}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {order.trackingNumber || 'No tracking yet'}
                        </p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <OrderStatusLabel status={order.status} />
                        {refunded > 0 && (
                          <p className="text-[11px] text-rose-600 tabular-nums">
                            Refunded {formatPhp(refunded)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatPhp(order.totalPhp)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectOrder(order.id)}
                          className="text-xs font-medium text-[#0B3B8C] hover:underline"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of{' '}
              {filtered.length.toLocaleString('en-PH')} orders
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50"
              >
                Previous
              </button>
              <span className="tabular-nums font-medium text-slate-800">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Order Detail & Modification Drawer */}
      {selectedOrder && (
        <OrderDetailDrawer
          key={selectedOrder.id}
          order={selectedOrder}
          onClose={() => onSelectOrder(null)}
          onUpdateOrder={onUpdateOrder}
          onFulfillOrder={onFulfillOrder}
          onRefundOrder={onRefundOrder}
          onAddOrderNote={onAddOrderNote}
          onCancelOrder={onCancelOrder}
        />
      )}

      {/* Manual Order Modal */}
      {showCreateModal && (
        <CreateOrderModal
          onClose={() => setShowCreateModal(false)}
          onCreate={(draft) => {
            onCreateOrder(draft);
            setShowCreateModal(false);
          }}
        />
      )}
    </div>
  );
}

function OrderDetailDrawer({
  order,
  onClose,
  onUpdateOrder,
  onFulfillOrder,
  onRefundOrder,
  onAddOrderNote,
  onCancelOrder,
}: {
  order: Order;
  onClose: () => void;
  onUpdateOrder: OrdersViewProps['onUpdateOrder'];
  onFulfillOrder: OrdersViewProps['onFulfillOrder'];
  onRefundOrder: OrdersViewProps['onRefundOrder'];
  onAddOrderNote: OrdersViewProps['onAddOrderNote'];
  onCancelOrder: OrdersViewProps['onCancelOrder'];
}) {
  const [status, setStatus] = useState<OrderStatus>(order.status);
  const [courier, setCourier] = useState(order.courier);
  const [trackingNumber, setTrackingNumber] = useState(order.trackingNumber);
  const [trackingUrl, setTrackingUrl] = useState(order.trackingUrl || '');
  const [shippingAddress, setShippingAddress] = useState(order.shippingAddress);
  const [eta, setEta] = useState(order.eta);
  const [notifyCustomer, setNotifyCustomer] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fulfilling, setFulfilling] = useState(false);

  // Refund state
  const { refundedPhp, remainingPhp, isFullyRefunded } = calculateRefundSummary(order);
  const [refundAmount, setRefundAmount] = useState(remainingPhp > 0 ? String(remainingPhp) : '0');
  const [refundReason, setRefundReason] = useState('');
  const [refundRestock, setRefundRestock] = useState(false);
  const [refunding, setRefunding] = useState(false);

  const [noteBody, setNoteBody] = useState('');
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('customer');
  const [restockItems, setRestockItems] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  const verifiedTrackingHref = safeTrackingHref(order.trackingUrl);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateOrder(order.id, {
        status,
        courier,
        trackingNumber: trackingNumber.trim(),
        trackingUrl: trackingUrl.trim(),
        shippingAddress: shippingAddress.trim(),
        eta: eta.trim(),
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePushFulfillment = async () => {
    if (!trackingNumber.trim()) return;
    setFulfilling(true);
    try {
      await onFulfillOrder(order.id, {
        courier,
        trackingNumber: trackingNumber.trim(),
        trackingUrl: trackingUrl.trim(),
        notifyCustomer,
      });
      setStatus('Shipped');
    } finally {
      setFulfilling(false);
    }
  };

  const handleRefundSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const numeric = Number(refundAmount);
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > remainingPhp + 0.01) return;
    setRefunding(true);
    try {
      await onRefundOrder(order.id, {
        amountPhp: Math.min(numeric, remainingPhp),
        reason: refundReason.trim() || 'Partial CS refund',
        restock: refundRestock,
      });
      setRefundReason('');
      setRefundAmount(String(Math.max(0, remainingPhp - numeric)));
    } finally {
      setRefunding(false);
    }
  };

  const handleNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    onAddOrderNote(order.id, CS_AGENTS[0], noteBody.trim());
    setNoteBody('');
  };

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCancelling(true);
    try {
      await onCancelOrder(order.id, cancelReason, restockItems);
      setStatus('Cancelled');
      setShowCancelForm(false);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35" role="dialog" aria-modal="true" aria-label={`Order ${order.id} management`}>
      <button type="button" onClick={onClose} className="flex-1 cursor-default" aria-label="Close order drawer backdrop" />
      <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-slate-200 shadow-2xl flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 sticky top-0 bg-white z-10">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 font-mono">{order.id}</h2>
              <span className="text-slate-300">·</span>
              <OrderStatusLabel status={order.status} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Shopify ID <span className="font-mono">{order.shopifyOrderId}</span> · Placed {formatDateTime(order.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order details"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Customer summary */}
          <section className="space-y-1">
            <h3 className="text-xs font-semibold text-slate-500">Customer</h3>
            <p className="text-sm font-semibold text-slate-900">{order.customerName}</p>
            <p className="text-xs text-slate-600">
              {order.customerEmail} · {order.customerPhone}
            </p>
            <p className="text-xs text-slate-500">
              {order.paymentMethod} · Payment status: <span className="font-medium text-slate-700">{order.paymentStatus}</span>
              {refundedPhp > 0 && ` · Refunded ${formatPhp(refundedPhp)}`}
            </p>
          </section>

          {/* Line items */}
          <section className="border-t border-slate-200 pt-5">
            <h3 className="text-xs font-semibold text-slate-500 mb-3">Ordered items</h3>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {order.items.map((item) => (
                <div key={`${order.id}-${item.sku}`} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{item.sku}</span> · {item.variant} · Qty {item.quantity}
                    </p>
                  </div>
                  <p className="text-xs font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatPhp(item.unitPricePhp * item.quantity)}
                  </p>
                </div>
              ))}
              <div className="px-4 py-3 bg-slate-50 flex items-center justify-between text-sm font-semibold text-slate-900">
                <span>Order total</span>
                <span className="font-mono tabular-nums">{formatPhp(order.totalPhp)}</span>
              </div>
            </div>
          </section>

          {/* Two-Way Fulfillment & Modification Form */}
          <form onSubmit={handleSave} className="border-t border-slate-200 pt-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Two-way Shopify fulfillment & shipping</h3>
              {verifiedTrackingHref && (
                <a
                  href={verifiedTrackingHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0B3B8C] hover:underline"
                >
                  Open courier link
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="drawer-status" className="block text-xs font-medium text-slate-600 mb-1">
                  Order status
                </label>
                <select
                  id="drawer-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as OrderStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Pending">Pending</option>
                  <option value="Processing">Processing</option>
                  <option value="Shipped">Shipped</option>
                  <option value="Delivered">Delivered</option>
                  <option value="Returned">Returned</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
              <div>
                <label htmlFor="drawer-courier" className="block text-xs font-medium text-slate-600 mb-1">
                  Courier / logistics
                </label>
                <select
                  id="drawer-courier"
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {COURIERS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="drawer-tracking" className="block text-xs font-medium text-slate-600 mb-1">
                  Tracking number
                </label>
                <input
                  id="drawer-tracking"
                  type="text"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="e.g. URXF-2026-8841"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="drawer-eta" className="block text-xs font-medium text-slate-600 mb-1">
                  Delivery ETA / window
                </label>
                <input
                  id="drawer-eta"
                  type="text"
                  value={eta}
                  onChange={(e) => setEta(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="drawer-tracking-url" className="block text-xs font-medium text-slate-600 mb-1">
                Courier tracking URL (HTTPS)
              </label>
              <input
                id="drawer-tracking-url"
                type="url"
                value={trackingUrl}
                onChange={(e) => setTrackingUrl(e.target.value)}
                placeholder="https://track.transportify.com.ph/..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="drawer-address" className="block text-xs font-medium text-slate-600 mb-1">
                Shipping address
              </label>
              <textarea
                id="drawer-address"
                rows={2}
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={notifyCustomer}
                onChange={(e) => setNotifyCustomer(e.target.checked)}
              />
              Notify customer by email when pushing Shopify fulfillment
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
                {order.status !== 'Cancelled' && (
                  <button
                    type="button"
                    disabled={fulfilling || !trackingNumber.trim()}
                    onClick={handlePushFulfillment}
                    className="px-3.5 py-2 text-xs font-medium text-[#0B3B8C] bg-[#0B3B8C]/10 hover:bg-[#0B3B8C]/15 rounded-lg disabled:opacity-50"
                  >
                    {fulfilling ? 'Fulfilling...' : 'Push fulfillment to Shopify'}
                  </button>
                )}
              </div>
              {order.status !== 'Cancelled' && order.status !== 'Delivered' && (
                <button
                  type="button"
                  onClick={() => setShowCancelForm((prev) => !prev)}
                  className="px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg"
                >
                  Cancel order
                </button>
              )}
            </div>
          </form>

          {/* Refund Processing Section */}
          <section className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Partial & full refund processing</h3>
              <span className="text-xs font-mono text-slate-600 tabular-nums">
                Refundable: {formatPhp(remainingPhp)}
              </span>
            </div>

            {order.refunds && order.refunds.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50">
                {order.refunds.map((rf) => (
                  <div key={rf.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-slate-800">{rf.reason}</p>
                      <p className="text-slate-500">
                        {rf.actor} · {formatDateTime(rf.createdAt)} {rf.restock ? '· Restocked' : ''}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                      -{formatPhp(rf.amountPhp)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {isFullyRefunded ? (
              <p className="text-xs text-emerald-700 font-medium">
                Full order amount ({formatPhp(order.totalPhp)}) has been refunded.
              </p>
            ) : (
              <form onSubmit={handleRefundSubmit} className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="refund-amount" className="text-xs font-medium text-slate-600">
                        Amount (PHP)
                      </label>
                      <button
                        type="button"
                        onClick={() => setRefundAmount(String(remainingPhp))}
                        className="text-[11px] font-medium text-[#0B3B8C] hover:underline"
                      >
                        Full balance
                      </button>
                    </div>
                    <input
                      id="refund-amount"
                      type="number"
                      min={1}
                      max={remainingPhp}
                      step="0.01"
                      value={refundAmount}
                      onChange={(e) => setRefundAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="refund-reason" className="block text-xs font-medium text-slate-600 mb-1">
                      Refund reason
                    </label>
                    <input
                      id="refund-reason"
                      type="text"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder="e.g. Damaged edge, goodwill credit"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={refundRestock}
                      onChange={(e) => setRefundRestock(e.target.checked)}
                    />
                    Restock returned quantity
                  </label>
                  <button
                    type="submit"
                    disabled={refunding}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
                  >
                    {refunding ? 'Processing...' : 'Issue refund'}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Inline Cancel Confirmation */}
          {showCancelForm && (
            <form onSubmit={handleCancelSubmit} className="p-4 bg-rose-50 border border-rose-200 rounded-lg space-y-3">
              <h4 className="text-sm font-semibold text-rose-900">Confirm order cancellation</h4>
              <div>
                <label htmlFor="cancel-reason" className="block text-xs font-medium text-rose-800 mb-1">
                  Cancellation reason
                </label>
                <select
                  id="cancel-reason"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-rose-200 rounded-lg"
                >
                  <option value="customer">Customer request / changed mind</option>
                  <option value="inventory">Out of stock / hub shortage</option>
                  <option value="declined">Payment declined or unverified</option>
                  <option value="fraud">Flagged order review</option>
                  <option value="other">Other operational reason</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-rose-900">
                <input
                  type="checkbox"
                  checked={restockItems}
                  onChange={(e) => setRestockItems(e.target.checked)}
                />
                Return reserved quantities back to Uratex inventory
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={cancelling}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800"
                >
                  {cancelling ? 'Cancelling...' : 'Confirm cancellation'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCancelForm(false)}
                  className="px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white rounded-lg"
                >
                  Keep order
                </button>
              </div>
            </form>
          )}

          {/* Tracking Timeline */}
          <section className="border-t border-slate-200 pt-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Delivery timeline</h3>
            <ol className="space-y-3 border-l border-slate-200 pl-4 ml-1">
              {order.trackingHistory.map((ev) => (
                <li key={ev.id} className="relative">
                  <p className="text-xs font-semibold text-slate-900">{ev.stage}</p>
                  <p className="text-xs text-slate-600">{ev.detail}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {ev.location} · {formatDateTime(ev.timestamp)}
                  </p>
                </li>
              ))}
            </ol>
          </section>

          {/* Internal Notes */}
          <section className="border-t border-slate-200 pt-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Internal CS notes</h3>
            <div className="space-y-2">
              {order.notes.length === 0 ? (
                <p className="text-xs text-slate-500">No notes logged for this order yet.</p>
              ) : (
                order.notes.map((n) => (
                  <div key={n.id} className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-xs text-slate-800">{n.body}</p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {n.author} · {formatDateTime(n.createdAt)}
                    </p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleNoteSubmit} className="flex gap-2">
              <label htmlFor="new-order-note" className="sr-only">
                Add internal order note
              </label>
              <input
                id="new-order-note"
                type="text"
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Log call outcome or delivery instruction..."
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                Add note
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}

function CreateOrderModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (draft: {
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    shippingAddress: string;
    city: string;
    region: DeliveryRegion;
    productName: string;
    sku: string;
    quantity: number;
    unitPricePhp: number;
    paymentMethod: string;
  }) => void;
}) {
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [city, setCity] = useState('Makati');
  const [region, setRegion] = useState<DeliveryRegion>('Metro Manila');
  const [productName, setProductName] = useState('Orthocare Balance Mattress');
  const [sku, setSku] = useState('URX-OCB-Q60');
  const [quantity, setQuantity] = useState(1);
  const [unitPricePhp, setUnitPricePhp] = useState(28990);
  const [paymentMethod, setPaymentMethod] = useState('GCash');
  const [error, setError] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !shippingAddress.trim()) {
      setError('Customer name and shipping address are required.');
      return;
    }
    onCreate({
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim() || 'customer@email.ph',
      customerPhone: customerPhone.trim() || '+63 900 000 0000',
      shippingAddress: shippingAddress.trim(),
      city: city.trim() || 'Makati',
      region,
      productName: productName.trim(),
      sku: sku.trim(),
      quantity: Math.max(1, Number(quantity) || 1),
      unitPricePhp: Math.max(1, Number(unitPricePhp) || 28990),
      paymentMethod,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Create manual order">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Create manual order</h2>
          <button type="button" onClick={onClose} aria-label="Close create order modal" className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="co-name" className="block text-xs font-medium text-slate-600 mb-1">Customer name *</label>
              <input id="co-name" type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
            </div>
            <div>
              <label htmlFor="co-email" className="block text-xs font-medium text-slate-600 mb-1">Email</label>
              <input id="co-email" type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label htmlFor="co-phone" className="block text-xs font-medium text-slate-600 mb-1">Mobile number</label>
              <input id="co-phone" type="text" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="+63 917..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label htmlFor="co-payment" className="block text-xs font-medium text-slate-600 mb-1">Payment method</label>
              <select id="co-payment" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="GCash">GCash</option>
                <option value="Maya">Maya</option>
                <option value="Credit Card (Visa)">Credit Card (Visa)</option>
                <option value="BDO Installment">BDO Installment</option>
                <option value="COD">COD</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="co-address" className="block text-xs font-medium text-slate-600 mb-1">Delivery address *</label>
            <input id="co-address" type="text" value={shippingAddress} onChange={(e) => setShippingAddress(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="co-city" className="block text-xs font-medium text-slate-600 mb-1">City</label>
              <input id="co-city" type="text" value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label htmlFor="co-region" className="block text-xs font-medium text-slate-600 mb-1">Region</label>
              <select id="co-region" value={region} onChange={(e) => setRegion(e.target.value as DeliveryRegion)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="Metro Manila">Metro Manila</option>
                <option value="Luzon">Luzon</option>
                <option value="Visayas">Visayas</option>
                <option value="Mindanao">Mindanao</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="co-product" className="block text-xs font-medium text-slate-600 mb-1">Product</label>
              <input id="co-product" type="text" value={productName} onChange={(e) => setProductName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label htmlFor="co-qty" className="block text-xs font-medium text-slate-600 mb-1">Qty</label>
              <input id="co-qty" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono" />
            </div>
            <div>
              <label htmlFor="co-sku" className="block text-xs font-medium text-slate-600 mb-1">SKU</label>
              <input id="co-sku" type="text" value={sku} onChange={(e) => setSku(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
            </div>
            <div className="col-span-2">
              <label htmlFor="co-price" className="block text-xs font-medium text-slate-600 mb-1">Unit price (PHP)</label>
              <input id="co-price" type="number" min={1} value={unitPricePhp} onChange={(e) => setUnitPricePhp(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg">
              Create order
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

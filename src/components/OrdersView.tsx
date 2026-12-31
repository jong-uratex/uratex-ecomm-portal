import { FormEvent, useMemo, useState } from 'react';
import { Download, Plus, Printer, Search, Truck, Upload, X } from 'lucide-react';
import { COURIERS } from '../data/seedData';
import {
  AuthUser,
  DeliveryRegion,
  FulfillmentStatus,
  InventoryItem,
  Order,
  OrderFulfillmentItem,
  OrderStatus,
  ShopifyStatusResponse,
} from '../types/portal';
import {
  buildCsvDocument,
  buildDispatchManifestRows,
  filterOrders,
  formatPhp,
  formatShortDate,
  getFulfillmentStatus,
  triggerCsvDownload,
} from '../utils/portalLogic';
import { hasPermission } from '../utils/rbac';
import { BulkTrackingCsvModal } from './order-detail/BulkTrackingCsvModal';
import { DispatchManifestModal } from './order-detail/DispatchManifestModal';
import { ShopifyOrderDetailView } from './ShopifyOrderDetailView';
import {
  FulfillmentStatusLabel,
  OrderStatusLabel,
  PaymentStatusLabel,
} from './StatusText';

interface OrdersViewProps {
  orders: Order[];
  inventory: InventoryItem[];
  currentUser: AuthUser | null;
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string | null) => void;
  onUpdateOrder: (
    orderId: string,
    updates: Partial<
      Pick<
        Order,
        | 'status'
        | 'fulfillmentStatus'
        | 'courier'
        | 'trackingNumber'
        | 'trackingUrl'
        | 'shippingAddress'
        | 'billingAddress'
        | 'eta'
        | 'tags'
        | 'additionalDetails'
      >
    >
  ) => Promise<void>;
  onBulkUpdateOrders: (
    orderIds: string[],
    updates: Partial<Pick<Order, 'status' | 'fulfillmentStatus' | 'courier'>>
  ) => void;
  onFulfillOrder: (
    orderId: string,
    payload: {
      courier: string;
      trackingNumber?: string;
      trackingUrl?: string;
      notifyCustomer: boolean;
      lineItems?: OrderFulfillmentItem[];
    }
  ) => Promise<void>;
  onRefundOrder: (
    orderId: string,
    payload: { amountPhp: number; reason: string; restock: boolean }
  ) => Promise<void>;
  onAddOrderNote: (orderId: string, author: string, body: string) => void;
  onAddTimelineComment: (orderId: string, author: string, body: string) => void;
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
  shopifyStatus?: ShopifyStatusResponse | null;
  onOpenSettings?: () => void;
}

const FULFILLMENT_TABS: Array<FulfillmentStatus | 'All'> = [
  'All',
  'Unfulfilled',
  'Partially fulfilled',
  'Fulfilled',
  'Restocked',
];

export function OrdersView({
  orders,
  inventory,
  currentUser,
  selectedOrderId,
  onSelectOrder,
  onUpdateOrder,
  onBulkUpdateOrders,
  onFulfillOrder,
  onRefundOrder,
  onAddOrderNote,
  onAddTimelineComment,
  onCancelOrder,
  onCreateOrder,
  shopifyStatus,
  onOpenSettings,
}: OrdersViewProps) {
  const canEdit = hasPermission(currentUser, 'orders:edit');
  const canFulfill = hasPermission(currentUser, 'orders:fulfill');
  const canExport = hasPermission(currentUser, 'orders:export');

  const [query, setQuery] = useState('');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<FulfillmentStatus | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'All'>('All');
  const [regionFilter, setRegionFilter] = useState<DeliveryRegion | 'All'>('All');
  const [yearFilter, setYearFilter] = useState<string>('All');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showBulkCsvModal, setShowBulkCsvModal] = useState(false);
  const [showManifestModal, setShowManifestModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCourier, setBulkCourier] = useState<string>(COURIERS[0]);
  const [fulfillingId, setFulfillingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;

  const { yearOptions, dateSpan } = useMemo(() => {
    const counts = new Map<string, number>();
    let oldestIso = '';
    let newestIso = '';
    for (const o of orders) {
      const iso = o.createdAt || '';
      if (iso && iso.length >= 4) {
        const yr = iso.slice(0, 4);
        if (/^\d{4}$/.test(yr)) {
          counts.set(yr, (counts.get(yr) || 0) + 1);
        }
        if (!oldestIso || iso < oldestIso) oldestIso = iso;
        if (!newestIso || iso > newestIso) newestIso = iso;
      }
    }
    const years = Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([year, count]) => ({ year, count }));
    return {
      yearOptions: years,
      dateSpan: oldestIso && newestIso ? { oldestIso, newestIso } : null,
    };
  }, [orders]);

  const filtered = useMemo(() => {
    const base = filterOrders(orders, query, statusFilter, regionFilter, fulfillmentFilter);
    const byYear =
      yearFilter === 'All'
        ? base
        : base.filter((o) => (o.createdAt || '').startsWith(yearFilter));
    return [...byYear].sort((a, b) => {
      const cmp = (a.createdAt || '').localeCompare(b.createdAt || '');
      return sortOrder === 'oldest' ? cmp : -cmp;
    });
  }, [orders, query, statusFilter, regionFilter, fulfillmentFilter, yearFilter, sortOrder]);

  const fulfillmentCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: orders.length,
      Unfulfilled: 0,
      'Partially fulfilled': 0,
      Fulfilled: 0,
      Restocked: 0,
    };
    for (const o of orders) {
      const f = getFulfillmentStatus(o);
      counts[f] = (counts[f] || 0) + 1;
    }
    return counts;
  }, [orders]);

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

  if (selectedOrder) {
    return (
      <ShopifyOrderDetailView
        key={selectedOrder.id}
        order={selectedOrder}
        allOrders={orders}
        inventory={inventory}
        currentUser={currentUser}
        onBack={() => onSelectOrder(null)}
        onUpdateOrder={onUpdateOrder}
        onFulfillOrder={onFulfillOrder}
        onRefundOrder={onRefundOrder}
        onAddOrderNote={onAddOrderNote}
        onAddTimelineComment={onAddTimelineComment}
        onCancelOrder={onCancelOrder}
      />
    );
  }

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

  const handleQuickFulfillRow = async (order: Order) => {
    setFulfillingId(order.id);
    try {
      await onFulfillOrder(order.id, {
        courier: order.courier || COURIERS[0],
        trackingNumber: order.trackingNumber || '',
        trackingUrl: order.trackingUrl || '',
        notifyCustomer: true,
      });
    } finally {
      setFulfillingId(null);
    }
  };

  const handleExport = () => {
    const csv = buildCsvDocument(
      [
        'Order ID',
        'Shopify ID',
        'Customer',
        'Email',
        'Date',
        'Region',
        'City',
        'Courier',
        'Tracking',
        'Payment',
        'Fulfillment Status',
        'Order Status',
        'Refunded (PHP)',
        'Total (PHP)',
      ],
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
        o.paymentStatus,
        getFulfillmentStatus(o),
        o.status,
        o.refundedPhp || 0,
        o.totalPhp,
      ])
    );
    triggerCsvDownload(`uratex-orders-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleExportManifest = (subset: Order[]) => {
    const csv = buildCsvDocument(
      [
        'Order ID',
        'Courier',
        'Tracking #',
        'Recipient',
        'Phone',
        'Delivery Address',
        'Region',
        'Items',
        'Status',
        'COD Due (PHP)',
        'ETA Window',
      ],
      buildDispatchManifestRows(subset)
    );
    triggerCsvDownload(
      `uratex-dispatch-manifest-${new Date().toISOString().slice(0, 10)}.csv`,
      csv
    );
  };

  const selectedOrderObjects = orders.filter((o) => selectedIds.includes(o.id));
  const showBulkActions = canEdit || canFulfill || canExport;

  return (
    <div className="space-y-5">
      {/* Top Toolbar: Fulfillment filter tabs + actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {FULFILLMENT_TABS.map((tab) => {
            const count = fulfillmentCounts[tab] || 0;
            const active = fulfillmentFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setFulfillmentFilter(tab);
                  setPage(1);
                }}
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
          {canFulfill && (
            <button
              type="button"
              onClick={() => setShowBulkCsvModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Bulk tracking CSV
            </button>
          )}
          {canExport && (
            <>
              <button
                type="button"
                onClick={() =>
                  handleExportManifest(
                    selectedOrderObjects.length > 0 ? selectedOrderObjects : filtered
                  )
                }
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
            </>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New order
            </button>
          )}
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && showBulkActions && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#0B3B8C]/5 border border-[#0B3B8C]/20 rounded-lg">
          <div className="flex items-center gap-3 text-xs font-medium text-slate-800">
            <span className="font-mono font-semibold text-[#0B3B8C]">{selectedIds.length}</span>{' '}
            selected
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-slate-500 hover:text-slate-800 underline"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(canFulfill || canEdit) && (
              <button
                type="button"
                onClick={() => setShowManifestModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Print manifest
              </button>
            )}
            {canFulfill && (
              <button
                type="button"
                onClick={() => {
                  onBulkUpdateOrders(selectedIds, {
                    status: 'Shipped',
                    fulfillmentStatus: 'Fulfilled',
                  });
                  setSelectedIds([]);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
              >
                Mark as fulfilled
              </button>
            )}
            {canEdit && (
              <>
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
              </>
            )}
            {canExport && (
              <button
                type="button"
                onClick={() => handleExportManifest(selectedOrderObjects)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
              >
                Export manifest
              </button>
            )}
          </div>
        </div>
      )}

      {/* 60-Day Shopify Scope Warning */}
      {shopifyStatus?.hasReadAllOrdersScope === false && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
          <div className="space-y-0.5">
            <p className="font-semibold">
              Older orders (2023–2025) are restricted by Shopify&apos;s 60-day default scope
            </p>
            <p className="text-amber-800 leading-relaxed">
              Your current access token does not include <span className="font-mono font-semibold">read_all_orders</span>.
              Enable <span className="font-mono">read_all_orders</span> in your Shopify app settings, regenerate the token in Settings, then click <span className="font-semibold">Sync Shopify</span> to pull all orders from 2023 to 2026.
            </p>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              Open Settings
            </button>
          )}
        </div>
      )}

      {/* Search, Order Status, Region, Year & Sort Filters */}
      <div className="flex flex-col lg:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="order-search-input" className="sr-only">
            Search orders by ID, customer name, or tracking number
          </label>
          <input
            id="order-search-input"
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by Order ID (#33348), customer name, SKU, or tracking number..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          />
        </div>
        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <label htmlFor="order-year-select" className="sr-only">
            Filter by order year
          </label>
          <select
            id="order-year-select"
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          >
            <option value="All">All years ({orders.length.toLocaleString('en-US')})</option>
            {yearOptions.map((y) => (
              <option key={y.year} value={y.year}>
                {y.year} ({y.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
          <label htmlFor="order-sort-select" className="sr-only">
            Sort orders by date
          </label>
          <select
            id="order-sort-select"
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value as 'newest' | 'oldest');
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
          <label htmlFor="order-status-select" className="sr-only">
            Filter by order status
          </label>
          <select
            id="order-status-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as OrderStatus | 'All');
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          >
            <option value="All">All statuses</option>
            <option value="Pending">Pending</option>
            <option value="Processing">Processing</option>
            <option value="Shipped">Shipped</option>
            <option value="Delivered">Delivered</option>
            <option value="Cancelled">Cancelled</option>
            <option value="Returned">Returned</option>
          </select>
          <label htmlFor="order-region-select" className="sr-only">
            Filter by delivery region
          </label>
          <select
            id="order-region-select"
            value={regionFilter}
            onChange={(e) => {
              setRegionFilter(e.target.value as DeliveryRegion | 'All');
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          >
            <option value="All">All regions</option>
            <option value="Metro Manila">Metro Manila</option>
            <option value="Luzon">Luzon</option>
            <option value="Visayas">Visayas</option>
            <option value="Mindanao">Mindanao</option>
          </select>
        </div>
      </div>

      {dateSpan && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Loaded <span className="font-semibold text-slate-700 tabular-nums">{orders.length.toLocaleString('en-US')}</span> orders spanning{' '}
            <span className="font-medium text-slate-700">{formatShortDate(dateSpan.oldestIso)}</span> to{' '}
            <span className="font-medium text-slate-700">{formatShortDate(dateSpan.newestIso)}</span>
          </span>
          {sortOrder === 'newest' && orders.length > PAGE_SIZE && (
            <button
              type="button"
              onClick={() => {
                setSortOrder('oldest');
                setPage(1);
              }}
              className="text-[#0B3B8C] font-medium hover:underline"
            >
              Jump to very first order
            </button>
          )}
        </div>
      )}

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
                <th className="text-left px-3 py-3">Order</th>
                <th className="text-left px-3 py-3">Customer</th>
                <th className="text-left px-3 py-3">Payment</th>
                <th className="text-left px-3 py-3">Fulfillment</th>
                <th className="text-left px-3 py-3">Items</th>
                <th className="text-left px-3 py-3">Status</th>
                <th className="text-right px-4 py-3">Total</th>
                <th className="text-right px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-sm text-slate-500">
                    No orders match your current search or filter.
                  </td>
                </tr>
              ) : (
                visibleOrders.map((order) => {
                  const checked = selectedIds.includes(order.id);
                  const refunded = Number(order.refundedPhp || 0);
                  const fStatus = getFulfillmentStatus(order);
                  const canQuickFulfill =
                    canFulfill &&
                    fStatus !== 'Fulfilled' &&
                    fStatus !== 'Restocked' &&
                    order.status !== 'Cancelled' &&
                    order.status !== 'Returned';
                  return (
                    <tr
                      key={order.id}
                      className={`hover:bg-slate-50 transition-colors ${
                        checked ? 'bg-[#0B3B8C]/[0.03]' : ''
                      }`}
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
                        <div className="text-xs text-slate-500">
                          {formatShortDate(order.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{order.customerName}</p>
                        <p className="text-xs text-slate-500">
                          {order.city} · {order.region}
                        </p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <PaymentStatusLabel status={order.paymentStatus} />
                        {refunded > 0 && (
                          <p className="text-[11px] text-rose-600 tabular-nums">
                            Refunded {formatPhp(refunded)}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <FulfillmentStatusLabel status={fStatus} />
                        <p className="text-[11px] text-slate-500 font-mono truncate max-w-[140px]">
                          {order.trackingNumber || order.fulfillmentLocation || 'No tracking'}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-xs text-slate-800 max-w-[200px] truncate">
                          {order.items[0]?.name || '—'}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {order.items.reduce((sum, i) => sum + i.quantity, 0)} unit(s) ·{' '}
                          {order.salesChannel || 'Online Store'}
                        </p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <OrderStatusLabel status={order.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatPhp(order.totalPhp)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {canQuickFulfill && (
                            <button
                              type="button"
                              disabled={fulfillingId === order.id}
                              onClick={() => void handleQuickFulfillRow(order)}
                              className="text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50"
                            >
                              {fulfillingId === order.id ? 'Fulfilling...' : 'Fulfill'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectOrder(order.id)}
                            className="text-xs font-medium text-[#0B3B8C] hover:underline"
                          >
                            Open
                          </button>
                        </div>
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
              Showing {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filtered.length)} of{' '}
              {filtered.length.toLocaleString('en-PH')} orders
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(1)}
                className="px-2.5 py-1.5 font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50"
              >
                First
              </button>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50"
              >
                Previous
              </button>
              <span className="px-2 tabular-nums font-medium text-slate-800">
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
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage(totalPages)}
                className="px-2.5 py-1.5 font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-50"
              >
                Last
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bulk Tracking CSV Modal */}
      {showBulkCsvModal && canFulfill && (
        <BulkTrackingCsvModal
          orders={orders}
          onClose={() => setShowBulkCsvModal(false)}
          onApplyRows={async (rows) => {
            for (const row of rows) {
              if (!row.matchedOrderId) continue;
              await onFulfillOrder(row.matchedOrderId, {
                courier: row.courier || 'Uratex Dedicated Fleet',
                trackingNumber: row.trackingNumber,
                trackingUrl: row.trackingUrl || undefined,
                notifyCustomer: true,
              });
            }
          }}
        />
      )}

      {/* Printable Daily Dispatch Manifest Modal */}
      {showManifestModal && selectedOrderObjects.length > 0 && (
        <DispatchManifestModal
          orders={selectedOrderObjects}
          preparedBy={currentUser?.fullName || 'Operations Team'}
          onClose={() => setShowManifestModal(false)}
        />
      )}

      {/* Manual Order Modal */}
      {showCreateModal && canEdit && (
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create manual order"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Create manual order</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create order modal"
            className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="co-name" className="block text-xs font-medium text-slate-600 mb-1">
                Customer name *
              </label>
              <input
                id="co-name"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                required
              />
            </div>
            <div>
              <label htmlFor="co-email" className="block text-xs font-medium text-slate-600 mb-1">
                Email
              </label>
              <input
                id="co-email"
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="co-phone" className="block text-xs font-medium text-slate-600 mb-1">
                Mobile number
              </label>
              <input
                id="co-phone"
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+63 917..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="co-payment" className="block text-xs font-medium text-slate-600 mb-1">
                Payment method
              </label>
              <select
                id="co-payment"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="GCash">GCash</option>
                <option value="Maya">Maya</option>
                <option value="Credit Card (Visa)">Credit Card (Visa)</option>
                <option value="BDO Installment">BDO Installment</option>
                <option value="COD">COD</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="co-address" className="block text-xs font-medium text-slate-600 mb-1">
              Delivery address *
            </label>
            <input
              id="co-address"
              type="text"
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="co-city" className="block text-xs font-medium text-slate-600 mb-1">
                City
              </label>
              <input
                id="co-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="co-region" className="block text-xs font-medium text-slate-600 mb-1">
                Region
              </label>
              <select
                id="co-region"
                value={region}
                onChange={(e) => setRegion(e.target.value as DeliveryRegion)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="Metro Manila">Metro Manila</option>
                <option value="Luzon">Luzon</option>
                <option value="Visayas">Visayas</option>
                <option value="Mindanao">Mindanao</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="co-product" className="block text-xs font-medium text-slate-600 mb-1">
                Product
              </label>
              <input
                id="co-product"
                type="text"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="co-qty" className="block text-xs font-medium text-slate-600 mb-1">
                Qty
              </label>
              <input
                id="co-qty"
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label htmlFor="co-sku" className="block text-xs font-medium text-slate-600 mb-1">
                SKU
              </label>
              <input
                id="co-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="co-price" className="block text-xs font-medium text-slate-600 mb-1">
                Unit price (PHP)
              </label>
              <input
                id="co-price"
                type="number"
                min={1}
                value={unitPricePhp}
                onChange={(e) => setUnitPricePhp(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg"
            >
              Create order
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

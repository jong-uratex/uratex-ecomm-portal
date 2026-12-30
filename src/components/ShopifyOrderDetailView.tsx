import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ExternalLink,
  Mail,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Tag,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { COURIERS } from '../data/seedData';
import {
  AuthUser,
  InventoryItem,
  Order,
  OrderAdditionalDetail,
  OrderStatus,
  OrderTimelineEvent,
} from '../types/portal';
import {
  buildOrderTimeline,
  calculateOrderBreakdown,
  formatDateTime,
  formatPhp,
  getFulfillmentStatus,
  groupTimelineByDate,
} from '../utils/portalLogic';
import { hasPermission } from '../utils/rbac';
import { fetchShopifyOrderEvents } from '../utils/shopifyApi';
import {
  FulfillmentStatusLabel,
  OrderStatusLabel,
  PaymentStatusLabel,
} from './StatusText';

interface ShopifyOrderDetailViewProps {
  order: Order;
  allOrders: Order[];
  inventory: InventoryItem[];
  currentUser: AuthUser | null;
  onBack: () => void;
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
  onFulfillOrder: (
    orderId: string,
    payload: {
      courier: string;
      trackingNumber?: string;
      trackingUrl?: string;
      notifyCustomer: boolean;
    }
  ) => Promise<void>;
  onRefundOrder: (
    orderId: string,
    payload: { amountPhp: number; reason: string; restock: boolean }
  ) => Promise<void>;
  onAddOrderNote: (orderId: string, author: string, body: string) => void;
  onAddTimelineComment: (orderId: string, author: string, body: string) => void;
  onCancelOrder: (orderId: string, reason: string, restock: boolean) => Promise<void>;
}

function safeTrackingHref(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function formatPhpExact(amount: number): string {
  return `₱${amount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
  return formatDateTime(iso);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function TimelineNodeIcon({ type }: { type: OrderTimelineEvent['type'] }) {
  switch (type) {
    case 'comment':
      return <MessageSquare className="w-3.5 h-3.5 text-[#0B3B8C]" />;
    case 'payment':
      return <CreditCard className="w-3.5 h-3.5 text-emerald-700" />;
    case 'fulfillment':
      return <Truck className="w-3.5 h-3.5 text-sky-700" />;
    case 'email':
      return <Mail className="w-3.5 h-3.5 text-slate-600" />;
    case 'risk':
      return <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />;
    case 'refund':
      return <RotateCcw className="w-3.5 h-3.5 text-rose-700" />;
    case 'cancel':
      return <XCircle className="w-3.5 h-3.5 text-rose-700" />;
    case 'note':
      return <Pencil className="w-3.5 h-3.5 text-amber-700" />;
    case 'edit':
      return <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />;
    default:
      return <span className="w-2 h-2 rounded-full bg-slate-700 block" />;
  }
}

export function ShopifyOrderDetailView({
  order,
  allOrders,
  inventory,
  currentUser,
  onBack,
  onUpdateOrder,
  onFulfillOrder,
  onRefundOrder,
  onAddOrderNote,
  onAddTimelineComment,
  onCancelOrder,
}: ShopifyOrderDetailViewProps) {
  const canEdit = hasPermission(currentUser, 'orders:edit');
  const canFulfill = hasPermission(currentUser, 'orders:fulfill');
  const canRefund = hasPermission(currentUser, 'orders:refund');
  const canCancel = hasPermission(currentUser, 'orders:cancel');
  const canComment = hasPermission(currentUser, 'workspace:write') || canEdit;

  const fulfillmentStatus = getFulfillmentStatus(order);
  const breakdown = useMemo(() => calculateOrderBreakdown(order), [order]);
  const verifiedTrackingHref = safeTrackingHref(order.trackingUrl);

  const inventoryImageBySku = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of inventory) {
      if (item.imageUrl) map.set(item.sku.toLowerCase(), item.imageUrl);
    }
    return map;
  }, [inventory]);

  const customerOrdersCount = useMemo(() => {
    if (typeof order.customerOrdersCount === 'number' && order.customerOrdersCount > 0) {
      return order.customerOrdersCount;
    }
    const key = (order.customerEmail || order.customerName).trim().toLowerCase();
    if (!key) return 1;
    return Math.max(
      1,
      allOrders.filter((o) => (o.customerEmail || o.customerName).trim().toLowerCase() === key).length
    );
  }, [allOrders, order.customerEmail, order.customerName, order.customerOrdersCount]);

  // Live Shopify timeline events
  const [liveEvents, setLiveEvents] = useState<OrderTimelineEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  // Header menus & modals
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showPrintView, setShowPrintView] = useState(false);
  const [showEditOrderPanel, setShowEditOrderPanel] = useState(false);
  const [showRefundPanel, setShowRefundPanel] = useState(false);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [showFulfillPanel, setShowFulfillPanel] = useState(false);
  const [showFulfillMenu, setShowFulfillMenu] = useState(false);

  // Fulfillment form
  const [courier, setCourier] = useState(order.courier || COURIERS[0]);
  const [trackingNumber, setTrackingNumber] = useState(order.trackingNumber || '');
  const [trackingUrl, setTrackingUrl] = useState(order.trackingUrl || '');
  const [notifyCustomer, setNotifyCustomer] = useState(true);
  const [fulfilling, setFulfilling] = useState(false);

  // Edit shipping / order status form
  const [status, setStatus] = useState<OrderStatus>(order.status);
  const [eta, setEta] = useState(order.eta);
  const [savingOrder, setSavingOrder] = useState(false);

  // Expanded line item properties
  const [expandedPropItems, setExpandedPropItems] = useState<Record<string, boolean>>({});

  // Refund form
  const [refundAmount, setRefundAmount] = useState(
    breakdown.remainingPhp > 0 ? String(breakdown.remainingPhp) : '0'
  );
  const [refundReason, setRefundReason] = useState('');
  const [refundRestock, setRefundRestock] = useState(false);
  const [refunding, setRefunding] = useState(false);

  // Cancel form
  const [cancelReason, setCancelReason] = useState('customer');
  const [restockItems, setRestockItems] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  // Right sidebar inline editors
  const [editingNotes, setEditingNotes] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [editingAddress, setEditingAddress] = useState(false);
  const [shippingAddressDraft, setShippingAddressDraft] = useState(order.shippingAddress);
  const [billingAddressDraft, setBillingAddressDraft] = useState(order.billingAddress || '');

  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsDraft, setDetailsDraft] = useState<OrderAdditionalDetail[]>(
    order.additionalDetails || []
  );
  const [newDetailName, setNewDetailName] = useState('');
  const [newDetailValue, setNewDetailValue] = useState('');

  const [newTag, setNewTag] = useState('');

  // Timeline composer & expand state
  const [commentBody, setCommentBody] = useState('');
  const [expandedEvents, setExpandedEvents] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setCourier(order.courier || COURIERS[0]);
    setTrackingNumber(order.trackingNumber || '');
    setTrackingUrl(order.trackingUrl || '');
    setStatus(order.status);
    setEta(order.eta);
    setShippingAddressDraft(order.shippingAddress);
    setBillingAddressDraft(order.billingAddress || '');
    setDetailsDraft(order.additionalDetails || []);
    setRefundAmount(breakdown.remainingPhp > 0 ? String(breakdown.remainingPhp) : '0');
  }, [order, breakdown.remainingPhp]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showPrintView) setShowPrintView(false);
        else if (showMoreMenu) setShowMoreMenu(false);
        else if (showFulfillMenu) setShowFulfillMenu(false);
        else onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack, showPrintView, showMoreMenu, showFulfillMenu]);

  const loadShopifyEvents = async () => {
    if (!order.shopifyOrderId || order.source !== 'shopify') return;
    setLoadingEvents(true);
    try {
      const res = await fetchShopifyOrderEvents(order.shopifyOrderId);
      if (res.live && res.events.length > 0) {
        setLiveEvents(res.events);
      }
    } finally {
      setLoadingEvents(false);
    }
  };

  useEffect(() => {
    setLiveEvents([]);
    if (order.source === 'shopify' && order.shopifyOrderId) {
      void loadShopifyEvents();
    }
  }, [order.id, order.shopifyOrderId, order.source]);

  const timelineEvents = useMemo(
    () => buildOrderTimeline(order, liveEvents),
    [order, liveEvents]
  );
  const timelineGroups = useMemo(
    () => groupTimelineByDate(timelineEvents),
    [timelineEvents]
  );

  const handleQuickFulfill = async (withTracking: boolean) => {
    setFulfilling(true);
    try {
      await onFulfillOrder(order.id, {
        courier,
        trackingNumber: withTracking ? trackingNumber.trim() : '',
        trackingUrl: withTracking ? trackingUrl.trim() : '',
        notifyCustomer,
      });
      setShowFulfillPanel(false);
      setShowFulfillMenu(false);
      setStatus('Shipped');
    } finally {
      setFulfilling(false);
    }
  };

  const handleSaveOrderEdits = async (e: FormEvent) => {
    e.preventDefault();
    setSavingOrder(true);
    try {
      await onUpdateOrder(order.id, {
        status,
        courier,
        trackingNumber: trackingNumber.trim(),
        trackingUrl: trackingUrl.trim(),
        eta: eta.trim(),
      });
      setShowEditOrderPanel(false);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleRefundSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const numeric = Number(refundAmount);
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > breakdown.remainingPhp + 0.01) {
      return;
    }
    setRefunding(true);
    try {
      await onRefundOrder(order.id, {
        amountPhp: Math.min(numeric, breakdown.remainingPhp),
        reason: refundReason.trim() || 'Partial CS refund',
        restock: refundRestock,
      });
      setRefundReason('');
      setShowRefundPanel(false);
    } finally {
      setRefunding(false);
    }
  };

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCancelling(true);
    try {
      await onCancelOrder(order.id, cancelReason, restockItems);
      setShowCancelForm(false);
    } finally {
      setCancelling(false);
    }
  };

  const handleSaveNote = (e: FormEvent) => {
    e.preventDefault();
    if (!noteDraft.trim()) return;
    onAddOrderNote(order.id, currentUser?.fullName || 'CS Team', noteDraft.trim());
    setNoteDraft('');
    setEditingNotes(false);
  };

  const handleSaveAddress = async (e: FormEvent) => {
    e.preventDefault();
    await onUpdateOrder(order.id, {
      shippingAddress: shippingAddressDraft.trim(),
      billingAddress: billingAddressDraft.trim() || undefined,
    });
    setEditingAddress(false);
  };

  const handleSaveDetails = async () => {
    const next = [...detailsDraft];
    if (newDetailName.trim()) {
      next.push({ name: newDetailName.trim(), value: newDetailValue.trim() });
    }
    await onUpdateOrder(order.id, { additionalDetails: next });
    setNewDetailName('');
    setNewDetailValue('');
    setEditingDetails(false);
  };

  const handleAddTag = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newTag.trim();
    if (!cleaned || order.tags.includes(cleaned)) return;
    await onUpdateOrder(order.id, { tags: [...order.tags, cleaned] });
    setNewTag('');
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    await onUpdateOrder(order.id, {
      tags: order.tags.filter((t) => t !== tagToRemove),
    });
  };

  const handleCommentSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    onAddTimelineComment(order.id, currentUser?.fullName || 'CS Team', commentBody.trim());
    setCommentBody('');
  };

  const isFulfilled = fulfillmentStatus === 'Fulfilled';
  const latestNote = order.notes[order.notes.length - 1];

  return (
    <div className="space-y-5 max-w-[1280px] mx-auto pb-10">
      {/* Shopify-style Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to orders list"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 pr-2 py-1 rounded-md hover:bg-slate-100 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Orders
            </button>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <h2 className="text-xl font-bold text-slate-900 font-mono tracking-tight">{order.id}</h2>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <PaymentStatusLabel status={order.paymentStatus} />
            <span className="text-slate-300" aria-hidden="true">·</span>
            <FulfillmentStatusLabel status={fulfillmentStatus} />
            {order.status === 'Cancelled' && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <OrderStatusLabel status="Cancelled" />
              </>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {formatDateTime(order.createdAt)} from {order.salesChannel || 'Online Store'}
            {order.shopifyOrderId ? (
              <>
                {' '}
                · Shopify ID <span className="font-mono">{order.shopifyOrderId}</span>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          {canRefund && !breakdown.isFullyRefunded && order.status !== 'Cancelled' && (
            <button
              type="button"
              onClick={() => setShowRefundPanel((prev) => !prev)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Refund
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowEditOrderPanel((prev) => !prev)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Edit
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowMoreMenu((prev) => !prev)}
              aria-label="More order actions"
              className="p-2 text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {showMoreMenu && (
              <div className="absolute right-0 mt-1.5 w-52 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-30 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setShowPrintView(true);
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print pick list & waybill
                </button>
                {order.source === 'shopify' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      void loadShopifyEvents();
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh Shopify timeline
                  </button>
                )}
                {canCancel && order.status !== 'Cancelled' && order.status !== 'Delivered' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowCancelForm(true);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-rose-700 hover:bg-rose-50 flex items-center gap-2 border-t border-slate-100 mt-1 pt-2"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Cancel order
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline Cancel Confirmation */}
      {showCancelForm && canCancel && (
        <form
          onSubmit={handleCancelSubmit}
          className="p-4 bg-rose-50 border border-rose-200 rounded-lg space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-rose-900">Cancel order {order.id}</h3>
            <button
              type="button"
              onClick={() => setShowCancelForm(false)}
              className="text-rose-700 hover:text-rose-900"
              aria-label="Close cancel form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sp-cancel-reason" className="block text-xs font-medium text-rose-800 mb-1">
                Cancellation reason
              </label>
              <select
                id="sp-cancel-reason"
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
            <label className="flex items-center gap-2 text-xs text-rose-900 sm:pt-6">
              <input
                type="checkbox"
                checked={restockItems}
                onChange={(e) => setRestockItems(e.target.checked)}
              />
              Return reserved items back to inventory
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={cancelling}
              className="px-4 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800 disabled:opacity-60"
            >
              {cancelling ? 'Cancelling...' : 'Confirm cancellation'}
            </button>
            <button
              type="button"
              onClick={() => setShowCancelForm(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-white rounded-lg"
            >
              Keep order
            </button>
          </div>
        </form>
      )}

      {/* Inline Order Edit Panel */}
      {showEditOrderPanel && canEdit && (
        <form
          onSubmit={handleSaveOrderEdits}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Edit order & shipping details</h3>
            <button
              type="button"
              onClick={() => setShowEditOrderPanel(false)}
              className="text-slate-500 hover:text-slate-900"
              aria-label="Close edit panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="sp-status" className="block text-xs font-medium text-slate-600 mb-1">
                Order status
              </label>
              <select
                id="sp-status"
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
              <label htmlFor="sp-courier" className="block text-xs font-medium text-slate-600 mb-1">
                Courier
              </label>
              <select
                id="sp-courier"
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
              <label htmlFor="sp-tracking" className="block text-xs font-medium text-slate-600 mb-1">
                Tracking number
              </label>
              <input
                id="sp-tracking"
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="e.g. URXF-2026-8841"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sp-eta" className="block text-xs font-medium text-slate-600 mb-1">
                Delivery ETA
              </label>
              <input
                id="sp-eta"
                type="text"
                value={eta}
                onChange={(e) => setEta(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label htmlFor="sp-tracking-url" className="block text-xs font-medium text-slate-600 mb-1">
              Courier tracking URL (HTTPS)
            </label>
            <input
              id="sp-tracking-url"
              type="url"
              value={trackingUrl}
              onChange={(e) => setTrackingUrl(e.target.value)}
              placeholder="https://track.transportify.com.ph/..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEditOrderPanel(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingOrder}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] disabled:opacity-60"
            >
              {savingOrder ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      )}

      {/* Main 2-Column Shopify Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        {/* LEFT COLUMN */}
        <div className="space-y-5 min-w-0">
          {/* Fulfillment Card */}
          <section className="bg-white border border-slate-200 rounded-lg">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {isFulfilled ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <Package className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                <FulfillmentStatusLabel status={fulfillmentStatus} />
                {order.fulfillmentLocation && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                      <MapPin className="w-3 h-3 text-slate-400" />
                      {order.fulfillmentLocation}
                    </span>
                  </>
                )}
              </div>

              {canFulfill &&
                !isFulfilled &&
                fulfillmentStatus !== 'Restocked' &&
                order.status !== 'Cancelled' &&
                order.status !== 'Returned' && (
                <div className="relative inline-flex items-stretch">
                  <button
                    type="button"
                    disabled={fulfilling}
                    onClick={() => void handleQuickFulfill(Boolean(trackingNumber.trim()))}
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-l-lg hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {fulfilling ? 'Fulfilling...' : 'Mark as fulfilled'}
                  </button>
                  <button
                    type="button"
                    aria-label="More fulfillment options"
                    onClick={() => setShowFulfillMenu((prev) => !prev)}
                    className="px-2 text-white bg-slate-900 border-l border-slate-700 rounded-r-lg hover:bg-slate-800 transition-colors"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                  {showFulfillMenu && (
                    <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-20 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setShowFulfillMenu(false);
                          setShowFulfillPanel(true);
                        }}
                        className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50"
                      >
                        Add tracking & fulfill
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuickFulfill(false)}
                        className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50"
                      >
                        Mark as fulfilled (no tracking)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Shipping & Fulfillment Details Sub-header */}
            <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <Truck className="w-3.5 h-3.5 text-slate-500" />
                  {order.shippingMethod || 'Standard Shipping'}
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>{order.courier}</span>
                {order.eta && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>{order.eta}</span>
                  </>
                )}
              </div>
              {order.trackingNumber && (
                <div className="flex items-center gap-2 font-mono text-slate-800">
                  <span>{order.trackingNumber}</span>
                  {verifiedTrackingHref && (
                    <a
                      href={verifiedTrackingHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#0B3B8C] hover:underline inline-flex items-center gap-0.5 font-sans font-medium"
                    >
                      Track
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Optional Add-Tracking Fulfillment Drawer */}
            {showFulfillPanel && canFulfill && (
              <div className="px-5 py-4 bg-[#0B3B8C]/[0.03] border-b border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900">Fulfill order with tracking</h4>
                  <button
                    type="button"
                    onClick={() => setShowFulfillPanel(false)}
                    className="text-slate-500 hover:text-slate-900"
                    aria-label="Close tracking fulfillment form"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="ful-courier" className="block text-[11px] font-medium text-slate-600 mb-1">
                      Courier
                    </label>
                    <select
                      id="ful-courier"
                      value={courier}
                      onChange={(e) => setCourier(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                    >
                      {COURIERS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ful-track" className="block text-[11px] font-medium text-slate-600 mb-1">
                      Tracking number (optional)
                    </label>
                    <input
                      id="ful-track"
                      type="text"
                      value={trackingNumber}
                      onChange={(e) => setTrackingNumber(e.target.value)}
                      placeholder="e.g. URXF-2026-8841"
                      className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="ful-url" className="block text-[11px] font-medium text-slate-600 mb-1">
                      Tracking URL (optional)
                    </label>
                    <input
                      id="ful-url"
                      type="url"
                      value={trackingUrl}
                      onChange={(e) => setTrackingUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={notifyCustomer}
                      onChange={(e) => setNotifyCustomer(e.target.checked)}
                    />
                    Notify customer by email
                  </label>
                  <button
                    type="button"
                    disabled={fulfilling}
                    onClick={() => void handleQuickFulfill(Boolean(trackingNumber.trim()))}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0B3B8C] rounded-md hover:bg-[#082B66] disabled:opacity-60"
                  >
                    {fulfilling ? 'Fulfilling...' : 'Fulfill items'}
                  </button>
                </div>
              </div>
            )}

            {/* Line Items */}
            <div className="divide-y divide-slate-100">
              {order.items.map((item, idx) => {
                const itemKey = `${order.id}-${item.sku}-${idx}`;
                const imgSrc = item.imageUrl || inventoryImageBySku.get(item.sku.toLowerCase());
                const props = item.properties || [];
                const propsExpanded = Boolean(expandedPropItems[itemKey]);
                const propsSummary = props
                  .map((p) => `${p.name}: ${p.value}`)
                  .join(' · ');

                return (
                  <div key={itemKey} className="px-5 py-4 flex items-start gap-4">
                    <div className="w-12 h-12 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden">
                      {imgSrc ? (
                        <img src={imgSrc} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <Package className="w-5 h-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">{item.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {item.variant}
                        <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                        <span className="font-mono">{item.sku}</span>
                      </p>
                      {props.length > 0 && (
                        <div className="mt-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPropItems((prev) => ({
                                ...prev,
                                [itemKey]: !prev[itemKey],
                              }))
                            }
                            className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-slate-800 max-w-full"
                          >
                            <span className="truncate font-mono">{propsSummary}</span>
                            {propsExpanded ? (
                              <ChevronUp className="w-3 h-3 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3 h-3 shrink-0" />
                            )}
                          </button>
                          {propsExpanded && (
                            <dl className="mt-1.5 pl-3 border-l border-slate-200 space-y-0.5 text-[11px]">
                              {props.map((p, pIdx) => (
                                <div key={`${itemKey}-p-${pIdx}`} className="flex gap-2">
                                  <dt className="font-mono text-slate-500">{p.name}:</dt>
                                  <dd className="text-slate-700 break-all">{p.value || '—'}</dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0 whitespace-nowrap">
                      <p className="text-xs text-slate-600 tabular-nums font-mono">
                        {formatPhpExact(item.unitPricePhp)} × {item.quantity}
                      </p>
                      <p className="text-xs font-semibold text-slate-900 tabular-nums font-mono mt-0.5">
                        {formatPhpExact(item.unitPricePhp * item.quantity)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Payment Summary Card */}
          <section className="bg-white border border-slate-200 rounded-lg">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 text-slate-600 shrink-0" />
                <PaymentStatusLabel status={order.paymentStatus} />
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="text-xs text-slate-500">{order.paymentMethod}</span>
              </div>
              {canRefund && !breakdown.isFullyRefunded && order.status !== 'Cancelled' && (
                <button
                  type="button"
                  onClick={() => setShowRefundPanel((prev) => !prev)}
                  className="text-xs font-medium text-[#0B3B8C] hover:underline"
                >
                  {showRefundPanel ? 'Close refund' : 'Issue refund'}
                </button>
              )}
            </div>

            <div className="px-5 py-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-600 w-24 shrink-0">Subtotal</span>
                <span className="text-slate-500 flex-1">
                  {breakdown.itemCount} item{breakdown.itemCount === 1 ? '' : 's'}
                </span>
                <span className="font-mono tabular-nums text-slate-900">
                  {formatPhpExact(breakdown.subtotalPhp)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-600 w-24 shrink-0">Shipping</span>
                <span className="text-slate-500 flex-1">
                  {order.shippingMethod || 'Standard Shipping'}
                  {typeof order.totalWeightKg === 'number' ? ` (${order.totalWeightKg.toFixed(1)} kg)` : ''}
                </span>
                <span className="font-mono tabular-nums text-slate-900">
                  {formatPhpExact(breakdown.shippingFeePhp)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-600 w-24 shrink-0">Taxes</span>
                <span className="text-slate-500 flex-1">
                  {formatPhpExact(breakdown.taxPhp)} PHP · VAT 12%
                </span>
                <span className="text-slate-600">
                  {breakdown.taxesIncluded ? 'Included' : 'Added'}
                </span>
              </div>
              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-sm font-semibold text-slate-900">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatPhpExact(breakdown.totalPhp)}</span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-700">
                <span>Paid</span>
                <span className="font-mono tabular-nums font-medium">
                  {formatPhpExact(breakdown.paidPhp)}
                </span>
              </div>
              {breakdown.refundedPhp > 0 && (
                <div className="flex items-center justify-between text-xs text-rose-700">
                  <span>Refunded</span>
                  <span className="font-mono tabular-nums font-semibold">
                    -{formatPhpExact(breakdown.refundedPhp)}
                  </span>
                </div>
              )}
            </div>

            {order.refunds && order.refunds.length > 0 && (
              <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/60 divide-y divide-slate-100">
                {order.refunds.map((rf) => (
                  <div key={rf.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-slate-800">{rf.reason}</p>
                      <p className="text-slate-500">
                        {rf.actor} · {formatDateTime(rf.createdAt)}
                        {rf.restock ? ' · Restocked' : ''}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                      -{formatPhpExact(rf.amountPhp)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {showRefundPanel && canRefund && !breakdown.isFullyRefunded && (
              <form
                onSubmit={handleRefundSubmit}
                className="px-5 py-4 border-t border-slate-200 bg-slate-50 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900">Issue refund</h4>
                  <span className="text-[11px] font-mono text-slate-600 tabular-nums">
                    Refundable: {formatPhpExact(breakdown.remainingPhp)}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="sp-refund-amt" className="text-[11px] font-medium text-slate-600">
                        Amount (PHP)
                      </label>
                      <button
                        type="button"
                        onClick={() => setRefundAmount(String(breakdown.remainingPhp))}
                        className="text-[11px] font-medium text-[#0B3B8C] hover:underline"
                      >
                        Full balance
                      </button>
                    </div>
                    <input
                      id="sp-refund-amt"
                      type="number"
                      min={1}
                      max={breakdown.remainingPhp}
                      step="0.01"
                      value={refundAmount}
                      onChange={(e) => setRefundAmount(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="sp-refund-reason" className="block text-[11px] font-medium text-slate-600 mb-1">
                      Reason
                    </label>
                    <input
                      id="sp-refund-reason"
                      type="text"
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder="e.g. Damaged edge, goodwill credit"
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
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
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60"
                  >
                    {refunding ? 'Processing...' : 'Refund ' + formatPhp(Number(refundAmount) || 0)}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Shopify-style Timeline */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Timeline</h3>
              {order.source === 'shopify' && (
                <button
                  type="button"
                  disabled={loadingEvents}
                  onClick={() => void loadShopifyEvents()}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingEvents ? 'animate-spin' : ''}`} />
                  {loadingEvents ? 'Loading Shopify events...' : 'Sync timeline'}
                </button>
              )}
            </div>

            {canComment && (
              <form
                onSubmit={handleCommentSubmit}
                className="bg-white border border-slate-200 rounded-lg overflow-hidden"
              >
                <div className="p-4 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-[#0B3B8C] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {getInitials(currentUser?.fullName || 'Uratex CS')}
                  </div>
                  <label htmlFor="timeline-comment" className="sr-only">
                    Leave a comment on this order timeline
                  </label>
                  <textarea
                    id="timeline-comment"
                    rows={2}
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Leave a comment..."
                    className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 resize-none focus:outline-none"
                  />
                </div>
                <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCommentBody((prev) =>
                          `${prev}${prev ? ' ' : ''}@${order.customerName} `
                        )
                      }
                      className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 rounded"
                    >
                      @customer
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCommentBody((prev) => `${prev}${prev ? ' ' : ''}${order.id} `)
                      }
                      className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 rounded"
                    >
                      #order
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCommentBody(
                          'Called customer to confirm delivery window and drop-off instructions.'
                        )
                      }
                      className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 rounded"
                    >
                      Call confirmed
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={!commentBody.trim()}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 transition-colors"
                  >
                    Post
                  </button>
                </div>
              </form>
            )}
            <p className="text-[11px] text-slate-500 text-right">
              Only you and other staff can see comments
            </p>

            {/* Date-grouped Timeline Feed */}
            <div className="space-y-5 pl-3">
              {timelineGroups.map((group) => (
                <div key={group.label} className="space-y-3">
                  <p className="text-xs font-medium text-slate-500 pl-7">{group.label}</p>
                  <div className="relative space-y-4 before:content-[''] before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
                    {group.events.map((ev) => {
                      const hasDetail = Boolean(ev.detail && ev.detail.trim().length > 0);
                      const isExpanded = Boolean(expandedEvents[ev.id] || ev.type === 'comment');
                      return (
                        <div key={ev.id} className="relative flex items-start gap-4">
                          <div className="w-5 h-5 rounded-md bg-white border border-slate-200 flex items-center justify-center shrink-0 z-10 mt-0.5">
                            <TimelineNodeIcon type={ev.type} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                {hasDetail ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedEvents((prev) => ({
                                        ...prev,
                                        [ev.id]: !prev[ev.id],
                                      }))
                                    }
                                    className="text-left text-xs text-slate-800 hover:text-slate-950 inline-flex items-center gap-1"
                                  >
                                    <span className={ev.type === 'comment' ? 'font-medium' : ''}>
                                      {ev.message}
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3 h-3 text-slate-400 shrink-0" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                                    )}
                                  </button>
                                ) : (
                                  <p
                                    className={`text-xs text-slate-800 ${
                                      ev.type === 'comment' ? 'font-medium' : ''
                                    }`}
                                  >
                                    {ev.message}
                                  </p>
                                )}
                                {hasDetail && isExpanded && (
                                  <p className="mt-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 whitespace-pre-wrap">
                                    {ev.detail}
                                  </p>
                                )}
                              </div>
                              <span
                                className="text-[11px] text-slate-400 whitespace-nowrap shrink-0 tabular-nums"
                                title={formatDateTime(ev.timestamp)}
                              >
                                {formatRelativeTime(ev.timestamp)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* RIGHT SIDEBAR COLUMN */}
        <aside className="space-y-4">
          {/* Customer */}
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">Customer</h3>
            <p className="text-sm font-medium text-[#0B3B8C]">{order.customerName}</p>
            <p className="text-xs text-slate-600 tabular-nums">
              {customerOrdersCount} order{customerOrdersCount === 1 ? '' : 's'}
            </p>
            <div className="pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-600">
              {order.customerEmail && <p className="break-all">{order.customerEmail}</p>}
              {order.customerPhone && <p className="font-mono">{order.customerPhone}</p>}
            </div>
          </section>

          {/* Notes */}
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Notes</h3>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNotes((prev) => !prev);
                    setNoteDraft(latestNote?.body || '');
                  }}
                  aria-label="Edit order note"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {editingNotes && canEdit ? (
              <form onSubmit={handleSaveNote} className="space-y-2">
                <textarea
                  rows={3}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Add delivery or customer note..."
                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingNotes(false)}
                    className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 rounded"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 text-xs font-medium text-white bg-slate-900 rounded"
                  >
                    Save
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-slate-700 whitespace-pre-wrap">
                {latestNote?.body || 'No notes from customer.'}
              </p>
            )}
          </section>

          {/* Shipping & Billing Address */}
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Shipping and billing address</h3>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setEditingAddress((prev) => !prev)}
                  aria-label="Edit shipping and billing address"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {editingAddress && canEdit ? (
              <form onSubmit={handleSaveAddress} className="space-y-2">
                <div>
                  <label htmlFor="sp-ship-addr" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Shipping address
                  </label>
                  <textarea
                    id="sp-ship-addr"
                    rows={3}
                    value={shippingAddressDraft}
                    onChange={(e) => setShippingAddressDraft(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="sp-bill-addr" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Billing address (blank = same as shipping)
                  </label>
                  <textarea
                    id="sp-bill-addr"
                    rows={2}
                    value={billingAddressDraft}
                    onChange={(e) => setBillingAddressDraft(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingAddress(false)}
                    className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 rounded"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 text-xs font-medium text-white bg-slate-900 rounded"
                  >
                    Save
                  </button>
                </div>
              </form>
            ) : (
              <div className="text-xs text-slate-700 space-y-2">
                <div className="space-y-0.5">
                  <p className="font-medium text-slate-900">{order.customerName}</p>
                  <p className="whitespace-pre-line">{order.shippingAddress}</p>
                  <p className="text-slate-500">
                    {order.city} · {order.region}
                  </p>
                  {order.customerPhone && (
                    <p className="font-mono text-slate-600">{order.customerPhone}</p>
                  )}
                </div>
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-[11px] font-medium text-slate-500 mb-0.5">Billing address</p>
                  <p className="text-slate-600">
                    {order.billingAddress || 'Same as shipping address'}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Additional Details */}
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Additional details</h3>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setEditingDetails((prev) => !prev)}
                  aria-label="Edit additional details"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {editingDetails && canEdit ? (
              <div className="space-y-2">
                {detailsDraft.map((item, idx) => (
                  <div key={`${item.name}-${idx}`} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) =>
                        setDetailsDraft((prev) =>
                          prev.map((d, i) => (i === idx ? { ...d, name: e.target.value } : d))
                        )
                      }
                      className="w-24 px-2 py-1 text-xs border border-slate-200 rounded"
                    />
                    <input
                      type="text"
                      value={item.value}
                      onChange={(e) =>
                        setDetailsDraft((prev) =>
                          prev.map((d, i) => (i === idx ? { ...d, value: e.target.value } : d))
                        )
                      }
                      className="flex-1 min-w-0 px-2 py-1 text-xs border border-slate-200 rounded"
                    />
                    <button
                      type="button"
                      onClick={() => setDetailsDraft((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${item.name}`}
                      className="p-1 text-slate-400 hover:text-rose-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                  <input
                    type="text"
                    placeholder="Key"
                    value={newDetailName}
                    onChange={(e) => setNewDetailName(e.target.value)}
                    className="w-24 px-2 py-1 text-xs border border-slate-200 rounded"
                  />
                  <input
                    type="text"
                    placeholder="Value"
                    value={newDetailValue}
                    onChange={(e) => setNewDetailValue(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1 text-xs border border-slate-200 rounded"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingDetails(false)}
                    className="px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 rounded"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveDetails()}
                    className="px-3 py-1 text-xs font-medium text-white bg-slate-900 rounded"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : order.additionalDetails && order.additionalDetails.length > 0 ? (
              <dl className="space-y-1.5 text-xs">
                {order.additionalDetails.map((d, idx) => (
                  <div key={`${d.name}-${idx}`}>
                    <dt className="text-slate-500">{d.name}</dt>
                    <dd className="text-slate-800 break-words">{d.value || '—'}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-xs text-slate-500">No additional details recorded.</p>
            )}
          </section>

          {/* Tags */}
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
            <div className="flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-slate-500" />
              <h3 className="text-xs font-semibold text-slate-900">Tags</h3>
            </div>
            {order.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 text-xs text-slate-700">
                {order.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 rounded text-slate-700"
                  >
                    {tag}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(tag)}
                        aria-label={`Remove tag ${tag}`}
                        className="text-slate-400 hover:text-slate-800"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No tags yet.</p>
            )}
            {canEdit && (
              <form onSubmit={handleAddTag} className="flex gap-1.5">
                <label htmlFor="sp-new-tag" className="sr-only">
                  Add order tag
                </label>
                <input
                  id="sp-new-tag"
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Add tag..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                />
                <button
                  type="submit"
                  aria-label="Add tag"
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            )}
          </section>

          {/* Conversion & Fraud Risk */}
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">Conversion & risk</h3>
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                Fraud risk
              </span>
              <span
                className={`font-semibold ${
                  order.fraudRisk === 'High'
                    ? 'text-rose-700'
                    : order.fraudRisk === 'Medium'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {order.fraudRisk || 'Low'}
              </span>
            </div>
            {order.confirmationNumber && (
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Confirmation</span>
                <span className="font-mono text-slate-800">{order.confirmationNumber}</span>
              </div>
            )}
            {order.checkoutId && (
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Checkout ID</span>
                <span className="font-mono text-slate-800 truncate max-w-[150px]">
                  #{order.checkoutId}
                </span>
              </div>
            )}
            <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
              Channel: {order.salesChannel || 'Online Store'} · {order.paymentMethod}
            </p>
          </section>
        </aside>
      </div>

      {/* Printable Pick List & Waybill Modal */}
      {showPrintView && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Printable pick list and waybill for ${order.id}`}
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between print:hidden">
              <h3 className="text-sm font-semibold text-slate-900">
                Pick list & waybill — {order.id}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0B3B8C] rounded-md hover:bg-[#082B66]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintView(false)}
                  aria-label="Close print preview"
                  className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-8 space-y-6 text-slate-900">
              <div className="flex items-start justify-between border-b border-slate-300 pb-4">
                <div>
                  <h2 className="text-lg font-bold tracking-tight">Uratex Ecomm Fulfillment</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pick List & Delivery Waybill · {order.fulfillmentLocation || 'Valenzuela Main Hub'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-lg font-bold">{order.id}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(order.createdAt)}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-6 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-slate-500 uppercase tracking-wide">Ship to</p>
                  <p className="font-semibold text-sm text-slate-900">{order.customerName}</p>
                  <p>{order.shippingAddress}</p>
                  <p>{order.city} · {order.region}</p>
                  <p className="font-mono">{order.customerPhone}</p>
                </div>
                <div className="space-y-1">
                  <p className="font-semibold text-slate-500 uppercase tracking-wide">Dispatch</p>
                  <p>Courier: <strong>{order.courier}</strong></p>
                  <p>Tracking: <span className="font-mono">{order.trackingNumber || 'Pending'}</span></p>
                  <p>Fulfillment: <strong>{fulfillmentStatus}</strong></p>
                  <p>Payment: <strong>{order.paymentMethod} ({order.paymentStatus})</strong></p>
                </div>
              </div>
              <table className="w-full text-xs border-t border-b border-slate-300">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="py-2 px-2 text-left">SKU</th>
                    <th className="py-2 px-2 text-left">Item</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {order.items.map((item, i) => (
                    <tr key={`${order.id}-pr-${i}`}>
                      <td className="py-2 px-2 font-mono">{item.sku}</td>
                      <td className="py-2 px-2">
                        {item.name} ({item.variant})
                      </td>
                      <td className="py-2 px-2 text-right font-mono">{item.quantity}</td>
                      <td className="py-2 px-2 text-right font-mono">
                        {formatPhpExact(item.unitPricePhp * item.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex items-end justify-between text-xs pt-2">
                <div className="text-slate-600 max-w-sm">
                  {latestNote?.body && (
                    <p>
                      <strong>Note:</strong> {latestNote.body}
                    </p>
                  )}
                </div>
                <div className="text-right space-y-1">
                  <p className="text-slate-500">Order total</p>
                  <p className="text-base font-bold font-mono">{formatPhpExact(breakdown.totalPhp)}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, MoreHorizontal, Printer, RefreshCw, XCircle } from 'lucide-react';
import { COURIERS } from '../data/seedData';
import {
  AuthUser,
  InventoryItem,
  Order,
  OrderFulfillmentItem,
  OrderStatus,
  OrderTimelineEvent,
} from '../types/portal';
import { formatDateTime, getFulfillmentStatus } from '../utils/portalLogic';
import { hasPermission } from '../utils/rbac';
import { fetchShopifyOrderEvents } from '../utils/shopifyApi';
import { OrderFulfillmentCard } from './order-detail/OrderFulfillmentCard';
import { OrderPaymentCard } from './order-detail/OrderPaymentCard';
import { OrderPrintModal } from './order-detail/OrderPrintModal';
import { OrderSidebarCards } from './order-detail/OrderSidebarCards';
import { OrderTimelineCard } from './order-detail/OrderTimelineCard';
import { FulfillmentStatusLabel, OrderStatusLabel, PaymentStatusLabel } from './StatusText';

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
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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
  const canComment = hasPermission(currentUser, 'workspace:write') || canEdit || canFulfill;

  const authorName = currentUser?.fullName || 'Uratex Staff';
  const authorInitials = getInitials(authorName);
  const fulfillmentStatus = getFulfillmentStatus(order);

  const [liveEvents, setLiveEvents] = useState<OrderTimelineEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showEditPanel, setShowEditPanel] = useState(false);
  const [showCancelPanel, setShowCancelPanel] = useState(false);
  const [printMode, setPrintMode] = useState<'picklist' | 'waybill' | null>(null);

  const [editStatus, setEditStatus] = useState<OrderStatus>(order.status);
  const [editCourier, setEditCourier] = useState(order.courier);
  const [editTracking, setEditTracking] = useState(order.trackingNumber);
  const [editEta, setEditEta] = useState(order.eta);
  const [cancelReason, setCancelReason] = useState('Customer requested cancellation');
  const [cancelRestock, setCancelRestock] = useState(true);

  const syncEvents = useCallback(async () => {
    if (!order.shopifyOrderId) return;
    setLoadingEvents(true);
    try {
      const res = await fetchShopifyOrderEvents(order.shopifyOrderId);
      if (Array.isArray(res.events)) setLiveEvents(res.events);
    } catch {
      // Keep local workspace timeline gracefully
    } finally {
      setLoadingEvents(false);
    }
  }, [order.shopifyOrderId]);

  useEffect(() => {
    void syncEvents();
  }, [syncEvents]);

  useEffect(() => {
    setEditStatus(order.status);
    setEditCourier(order.courier);
    setEditTracking(order.trackingNumber);
    setEditEta(order.eta);
  }, [order.id, order.status, order.courier, order.trackingNumber, order.eta]);

  const customerOrderCount =
    order.customerOrdersCount ??
    allOrders.filter((o) => o.customerEmail.toLowerCase() === order.customerEmail.toLowerCase())
      .length;

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    await onUpdateOrder(order.id, {
      status: editStatus,
      courier: editCourier,
      trackingNumber: editTracking.trim(),
      eta: editEta.trim() || order.eta,
    });
    setShowEditPanel(false);
  };

  const handleConfirmCancel = async (e: FormEvent) => {
    e.preventDefault();
    await onCancelOrder(order.id, cancelReason.trim() || 'Cancelled by staff', cancelRestock);
    setShowCancelPanel(false);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Orders
            </button>
            <span className="text-slate-300">/</span>
            <h1 className="font-mono text-xl font-bold text-slate-900 tracking-tight">{order.id}</h1>
            <span className="text-slate-300">·</span>
            <PaymentStatusLabel status={order.paymentStatus} />
            <span className="text-slate-300">·</span>
            <FulfillmentStatusLabel status={fulfillmentStatus} />
            {order.status === 'Cancelled' && (
              <>
                <span className="text-slate-300">·</span>
                <OrderStatusLabel status="Cancelled" />
              </>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {formatDateTime(order.createdAt)} from {order.salesChannel || 'Online Store'} · Shopify ID{' '}
            {order.shopifyOrderId}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowEditPanel((prev) => !prev)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Edit
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              aria-label="More order actions"
              onClick={() => setShowMoreMenu((prev) => !prev)}
              className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {showMoreMenu && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-52 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-20"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPrintMode('picklist');
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-400" />
                  Print pick list
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPrintMode('waybill');
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-400" />
                  Print shipping waybill
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void syncEvents();
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                  Refresh Shopify timeline
                </button>
                {canCancel && order.status !== 'Cancelled' && order.status !== 'Delivered' && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowCancelPanel(true);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-rose-700 hover:bg-rose-50 flex items-center gap-2 border-t border-slate-100 mt-1"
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

      {/* Inline Edit Panel */}
      {showEditPanel && canEdit && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label htmlFor="ed-status" className="block text-xs font-medium text-slate-700 mb-1">
              Order status
            </label>
            <select
              id="ed-status"
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as OrderStatus)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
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
            <label htmlFor="ed-courier" className="block text-xs font-medium text-slate-700 mb-1">
              Courier
            </label>
            <select
              id="ed-courier"
              value={editCourier}
              onChange={(e) => setEditCourier(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {COURIERS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ed-tracking" className="block text-xs font-medium text-slate-700 mb-1">
              Tracking number
            </label>
            <input
              id="ed-tracking"
              type="text"
              value={editTracking}
              onChange={(e) => setEditTracking(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Estimated delivery"
              value={editEta}
              onChange={(e) => setEditEta(e.target.value)}
              placeholder="ETA"
              className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Inline Cancel Panel */}
      {showCancelPanel && canCancel && (
        <form
          onSubmit={handleConfirmCancel}
          className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-3"
        >
          <p className="text-xs font-semibold text-rose-900">Cancel order {order.id}</p>
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason for cancellation"
            className="w-full px-3 py-2 text-xs bg-white border border-rose-200 rounded-lg"
          />
          <label className="inline-flex items-center gap-2 text-xs text-rose-900">
            <input
              type="checkbox"
              checked={cancelRestock}
              onChange={(e) => setCancelRestock(e.target.checked)}
              className="rounded border-rose-300"
            />
            Restock items to inventory
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCancelPanel(false)}
              className="px-3 py-1.5 text-xs bg-white border border-rose-200 rounded-lg"
            >
              Keep order
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800"
            >
              Confirm cancel
            </button>
          </div>
        </form>
      )}

      {/* Main 2-column Shopify layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <OrderFulfillmentCard
            order={order}
            inventory={inventory}
            canFulfill={canFulfill}
            onFulfillOrder={onFulfillOrder}
          />
          <OrderPaymentCard order={order} canRefund={canRefund} onRefundOrder={onRefundOrder} />
          <OrderTimelineCard
            order={order}
            authorName={authorName}
            authorInitials={authorInitials}
            liveEvents={liveEvents}
            loadingEvents={loadingEvents}
            canComment={canComment}
            onSyncTimeline={syncEvents}
            onAddComment={onAddTimelineComment}
          />
        </div>

        <OrderSidebarCards
          order={order}
          customerOrderCount={customerOrderCount}
          authorName={authorName}
          canEdit={canEdit}
          canComment={canComment}
          onUpdateOrder={onUpdateOrder}
          onAddOrderNote={onAddOrderNote}
        />
      </div>

      {printMode && (
        <OrderPrintModal order={order} mode={printMode} onClose={() => setPrintMode(null)} />
      )}
    </div>
  );
}

import { FormEvent, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MapPin,
  Package,
  Truck,
} from 'lucide-react';
import { COURIERS } from '../../data/seedData';
import { InventoryItem, Order, OrderFulfillmentItem } from '../../types/portal';
import { formatDateTime, formatPhp, getFulfillmentStatus } from '../../utils/portalLogic';
import { FulfillmentStatusLabel } from '../StatusText';

function safeTrackingHref(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

interface OrderFulfillmentCardProps {
  order: Order;
  inventory: InventoryItem[];
  canFulfill: boolean;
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
}

export function OrderFulfillmentCard({
  order,
  inventory,
  canFulfill,
  onFulfillOrder,
}: OrderFulfillmentCardProps) {
  const fulfillmentStatus = getFulfillmentStatus(order);
  const isFulfilled = fulfillmentStatus === 'Fulfilled';
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
  const [showFulfillMenu, setShowFulfillMenu] = useState(false);
  const [showFulfillPanel, setShowFulfillPanel] = useState(false);
  const [fulfilling, setFulfilling] = useState(false);
  const [courier, setCourier] = useState(order.courier || 'Uratex Dedicated Fleet');
  const [trackingNumber, setTrackingNumber] = useState(order.trackingNumber || '');
  const [trackingUrl, setTrackingUrl] = useState(order.trackingUrl || '');
  const [notifyCustomer, setNotifyCustomer] = useState(true);
  const [partialQuantities, setPartialQuantities] = useState<Record<string, number>>({});

  const inventoryBySku = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of inventory) map.set(item.sku.toLowerCase(), item);
    return map;
  }, [inventory]);

  const unfulfilledItems = useMemo(() => {
    return order.items
      .map((item) => {
        const already = isFulfilled
          ? item.quantity
          : Math.max(0, Math.min(item.quantity, Number(item.fulfilledQty || 0)));
        const remaining = Math.max(0, item.quantity - already);
        return { item, already, remaining };
      });
  }, [order.items, isFulfilled]);

  const totalRemaining = unfulfilledItems.reduce((sum, entry) => sum + entry.remaining, 0);
  const canShowFulfillAction =
    canFulfill &&
    !isFulfilled &&
    fulfillmentStatus !== 'Restocked' &&
    order.status !== 'Cancelled' &&
    order.status !== 'Returned' &&
    totalRemaining > 0;

  const openPartialPanel = () => {
    const defaults: Record<string, number> = {};
    for (const entry of unfulfilledItems) {
      if (entry.remaining > 0) defaults[entry.item.sku] = entry.remaining;
    }
    setPartialQuantities(defaults);
    setCourier(order.courier || 'Uratex Dedicated Fleet');
    setTrackingNumber('');
    setTrackingUrl('');
    setShowFulfillMenu(false);
    setShowFulfillPanel(true);
  };

  const handleQuickFulfill = async (includeTracking: boolean) => {
    setFulfilling(true);
    setShowFulfillMenu(false);
    try {
      await onFulfillOrder(order.id, {
        courier: courier || order.courier || 'Uratex Dedicated Fleet',
        trackingNumber: includeTracking ? trackingNumber.trim() : undefined,
        trackingUrl: includeTracking ? trackingUrl.trim() || undefined : undefined,
        notifyCustomer,
      });
      setShowFulfillPanel(false);
    } finally {
      setFulfilling(false);
    }
  };

  const handlePartialFulfillSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const selected: OrderFulfillmentItem[] = [];
    for (const entry of unfulfilledItems) {
      const want = Math.max(
        0,
        Math.min(entry.remaining, Math.floor(Number(partialQuantities[entry.item.sku] ?? 0)))
      );
      if (want > 0) {
        selected.push({ sku: entry.item.sku, name: entry.item.name, quantity: want });
      }
    }
    if (selected.length === 0) return;
    const isFullRemaining = selected.every((sel) => {
      const match = unfulfilledItems.find((u) => u.item.sku === sel.sku);
      return match ? sel.quantity >= match.remaining : true;
    }) && selected.length === unfulfilledItems.filter((u) => u.remaining > 0).length;

    setFulfilling(true);
    try {
      await onFulfillOrder(order.id, {
        courier: courier || order.courier || 'Uratex Dedicated Fleet',
        trackingNumber: trackingNumber.trim() || undefined,
        trackingUrl: trackingUrl.trim() || undefined,
        notifyCustomer,
        lineItems: isFullRemaining && (order.fulfillments?.length || 0) === 0 ? undefined : selected,
      });
      setShowFulfillPanel(false);
      setTrackingNumber('');
      setTrackingUrl('');
    } finally {
      setFulfilling(false);
    }
  };

  const trackingHref = safeTrackingHref(order.trackingUrl);

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {isFulfilled ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Package className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <FulfillmentStatusLabel status={fulfillmentStatus} />
            {totalRemaining > 0 && fulfillmentStatus === 'Partially fulfilled' && (
              <span className="text-xs text-slate-500 tabular-nums">
                ({totalRemaining} remaining)
              </span>
            )}
            {order.fulfillmentLocation && (
              <>
                <span className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                  <MapPin className="w-3 h-3 text-slate-400" />
                  {order.fulfillmentLocation}
                </span>
              </>
            )}
          </div>

          {canShowFulfillAction && (
            <div className="relative inline-flex items-stretch">
              <button
                type="button"
                disabled={fulfilling}
                onClick={() => void handleQuickFulfill(Boolean(trackingNumber.trim()))}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-l-lg hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {fulfilling ? 'Fulfilling...' : totalRemaining < order.items.reduce((s, i) => s + i.quantity, 0) ? 'Fulfill remaining' : 'Mark as fulfilled'}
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
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 w-60 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-20"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openPartialPanel}
                    className="w-full px-3 py-2 text-left text-xs text-slate-800 hover:bg-slate-50 font-medium"
                  >
                    Fulfill items &amp; add tracking...
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleQuickFulfill(false)}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
                  >
                    Mark all fulfilled (no tracking)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Shipping summary strip */}
        <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
            <Truck className="w-3.5 h-3.5 text-slate-400" />
            {order.shippingMethod || 'Standard Delivery'}
          </span>
          <span className="text-slate-300">·</span>
          <span>{order.courier || 'Unassigned courier'}</span>
          {order.trackingNumber && (
            <>
              <span className="text-slate-300">·</span>
              <span className="font-mono text-slate-800">{order.trackingNumber}</span>
              {trackingHref && (
                <a
                  href={trackingHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#0B3B8C] hover:underline"
                >
                  Track
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </>
          )}
          {order.eta && (
            <>
              <span className="text-slate-300">·</span>
              <span>{order.eta}</span>
            </>
          )}
        </div>

        {/* Line items */}
        <ul className="divide-y divide-slate-100">
          {unfulfilledItems.map(({ item, already, remaining }) => {
            const inv = inventoryBySku.get(item.sku.toLowerCase());
            const imgSrc = item.imageUrl || inv?.imageUrl;
            const hasProps = Boolean(item.properties && item.properties.length > 0);
            const isExpanded = Boolean(expandedItems[item.sku]);
            return (
              <li key={item.sku} className="px-5 py-4 space-y-2">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={item.name}
                        className="w-12 h-12 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                        <Package className="w-5 h-5 text-slate-400" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">{item.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {item.variant}
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-mono">{item.sku}</span>
                      </p>
                      {already > 0 && remaining > 0 && (
                        <p className="text-[11px] font-medium text-amber-700 mt-1 tabular-nums">
                          {already} fulfilled · {remaining} remaining
                        </p>
                      )}
                      {hasProps && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedItems((prev) => ({ ...prev, [item.sku]: !prev[item.sku] }))
                          }
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#0B3B8C] hover:underline"
                        >
                          {isExpanded ? 'Hide details' : `Show details (${item.properties!.length})`}
                          {isExpanded ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className="text-xs text-slate-500 font-mono">
                      {formatPhp(item.unitPricePhp)} × {item.quantity}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 font-mono mt-0.5">
                      {formatPhp(item.unitPricePhp * item.quantity)}
                    </p>
                  </div>
                </div>
                {hasProps && isExpanded && (
                  <dl className="ml-15 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    {item.properties!.map((prop) => (
                      <div key={prop.name} className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">{prop.name}</dt>
                        <dd className="font-medium text-slate-800">{prop.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>

        {/* Partial / Full Fulfillment Form */}
        {showFulfillPanel && canFulfill && (
          <form
            onSubmit={handlePartialFulfillSubmit}
            className="px-5 py-4 bg-slate-50 border-t border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                Select quantities to fulfill
              </h3>
              <button
                type="button"
                onClick={() => {
                  const all: Record<string, number> = {};
                  for (const entry of unfulfilledItems) {
                    if (entry.remaining > 0) all[entry.item.sku] = entry.remaining;
                  }
                  setPartialQuantities(all);
                }}
                className="text-xs font-medium text-[#0B3B8C] hover:underline"
              >
                Fill all remaining
              </button>
            </div>

            <div className="space-y-2">
              {unfulfilledItems
                .filter((u) => u.remaining > 0)
                .map(({ item, remaining }) => (
                  <div
                    key={item.sku}
                    className="flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 truncate">{item.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{item.sku}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label htmlFor={`fq-${item.sku}`} className="sr-only">
                        Quantity to fulfill for {item.name}
                      </label>
                      <input
                        id={`fq-${item.sku}`}
                        type="number"
                        min={0}
                        max={remaining}
                        value={partialQuantities[item.sku] ?? remaining}
                        onChange={(e) =>
                          setPartialQuantities((prev) => ({
                            ...prev,
                            [item.sku]: Math.max(
                              0,
                              Math.min(remaining, Math.floor(Number(e.target.value) || 0))
                            ),
                          }))
                        }
                        className="w-16 px-2 py-1 text-xs font-mono text-right border border-slate-200 rounded-md"
                      />
                      <span className="text-xs text-slate-500 tabular-nums">of {remaining}</span>
                    </div>
                  </div>
                ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="od-courier" className="block text-xs font-medium text-slate-700 mb-1">
                  Courier / fleet
                </label>
                <select
                  id="od-courier"
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                >
                  {COURIERS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="od-tracking" className="block text-xs font-medium text-slate-700 mb-1">
                  Tracking number (optional)
                </label>
                <input
                  id="od-tracking"
                  type="text"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="e.g. URXF-2026-9910"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="od-track-url" className="block text-xs font-medium text-slate-700 mb-1">
                  Tracking URL (optional, HTTPS only)
                </label>
                <input
                  id="od-track-url"
                  type="url"
                  value={trackingUrl}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyCustomer}
                onChange={(e) => setNotifyCustomer(e.target.checked)}
                className="rounded border-slate-300 text-[#0B3B8C]"
              />
              Send shipping confirmation email to customer
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowFulfillPanel(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={fulfilling}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
              >
                {fulfilling ? 'Saving...' : 'Confirm fulfillment'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Recorded partial/full shipment history */}
      {order.fulfillments && order.fulfillments.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800">
              Recorded shipments ({order.fulfillments.length})
            </h3>
          </div>
          <ul className="divide-y divide-slate-100">
            {order.fulfillments.map((shipment) => {
              const link = safeTrackingHref(shipment.trackingUrl);
              return (
                <li key={shipment.id} className="px-5 py-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {shipment.courier}
                      {shipment.trackingNumber && (
                        <span className="ml-2 font-mono font-normal text-slate-600">
                          {shipment.trackingNumber}
                        </span>
                      )}
                      {link && (
                        <a
                          href={link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-2 text-[#0B3B8C] hover:underline"
                        >
                          Track
                        </a>
                      )}
                    </span>
                    <span className="text-slate-500">
                      {formatDateTime(shipment.createdAt)} · {shipment.fulfilledBy}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    {shipment.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import {
  AuthUser,
  DeliveryRegion,
  Order,
  TrackingExceptionInfo,
} from '../types/portal';
import { formatDateTime, formatDurationHours, getOrderSlaInfo } from '../utils/portalLogic';
import { hasPermission } from '../utils/rbac';
import { OrderStatusLabel } from './StatusText';

interface TrackingViewProps {
  orders: Order[];
  currentUser: AuthUser | null;
  onInspectOrder: (orderId: string) => void;
  onFlagException: (
    orderId: string,
    exception: { code: TrackingExceptionInfo['code']; note: string }
  ) => void;
  onResolveException: (orderId: string) => void;
}

type TrackingTab = 'all' | 'active' | 'at_risk' | 'exceptions' | 'delivered';

function safeHttpsHref(raw?: string): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function TrackingView({
  orders,
  currentUser,
  onInspectOrder,
  onFlagException,
  onResolveException,
}: TrackingViewProps) {
  const canUpdateTracking =
    hasPermission(currentUser, 'orders:fulfill') || hasPermission(currentUser, 'orders:edit');

  const [query, setQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState<DeliveryRegion | 'All'>('All');
  const [courierFilter, setCourierFilter] = useState<string>('All');
  const [activeTab, setActiveTab] = useState<TrackingTab>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exceptionOrder, setExceptionOrder] = useState<Order | null>(null);
  const [exceptionCode, setExceptionCode] =
    useState<TrackingExceptionInfo['code']>('Failed Delivery');
  const [exceptionNote, setExceptionNote] = useState('');

  const couriers = useMemo(() => {
    const set = new Set<string>();
    for (const o of orders) {
      if (o.courier) set.add(o.courier);
    }
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [orders]);

  const enrichedOrders = useMemo(() => {
    const nowMs = Date.now();
    return orders
      .filter((o) => o.status !== 'Cancelled')
      .map((order) => ({ order, sla: getOrderSlaInfo(order, nowMs) }));
  }, [orders]);

  const summary = useMemo(() => {
    let activeTransit = 0;
    let atRiskOrOverdue = 0;
    let openExceptions = 0;
    let onTimeDelivered = 0;
    let deliveredTotal = 0;
    for (const { order, sla } of enrichedOrders) {
      if (order.status === 'Shipped') activeTransit += 1;
      if (sla.state === 'At Risk' || sla.state === 'Overdue') atRiskOrOverdue += 1;
      if (sla.state === 'Exception') openExceptions += 1;
      if (order.status === 'Delivered') {
        deliveredTotal += 1;
        if (sla.remainingHours >= 0) onTimeDelivered += 1;
      }
    }
    const onTimePct = deliveredTotal > 0 ? Math.round((onTimeDelivered / deliveredTotal) * 100) : 100;
    return { activeTransit, atRiskOrOverdue, openExceptions, deliveredTotal, onTimePct };
  }, [enrichedOrders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedOrders.filter(({ order, sla }) => {
      if (regionFilter !== 'All' && order.region !== regionFilter) return false;
      if (courierFilter !== 'All' && order.courier !== courierFilter) return false;
      if (activeTab === 'active' && order.status !== 'Shipped') return false;
      if (activeTab === 'at_risk' && sla.state !== 'At Risk' && sla.state !== 'Overdue') return false;
      if (activeTab === 'exceptions' && sla.state !== 'Exception') return false;
      if (activeTab === 'delivered' && order.status !== 'Delivered') return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.trackingNumber.toLowerCase().includes(q) ||
        order.courier.toLowerCase().includes(q) ||
        order.city.toLowerCase().includes(q)
      );
    });
  }, [enrichedOrders, query, regionFilter, courierFilter, activeTab]);

  const stages = [
    {
      key: 'staging',
      title: 'Awaiting dispatch',
      subtitle: 'Pending confirmation or hub staging',
      items: filtered.filter(({ order }) => order.status === 'Pending' || order.status === 'Processing'),
    },
    {
      key: 'transit',
      title: 'In transit',
      subtitle: 'Out with Uratex Fleet or partner courier',
      items: filtered.filter(({ order }) => order.status === 'Shipped'),
    },
    {
      key: 'exceptions',
      title: 'Exceptions & overdue',
      subtitle: 'Needs CS follow-up or re-attempt',
      items: filtered.filter(
        ({ order, sla }) =>
          sla.state === 'Exception' ||
          sla.state === 'Overdue' ||
          order.status === 'Returned'
      ),
    },
    {
      key: 'delivered',
      title: 'Completed deliveries',
      subtitle: 'Signed & received by customer',
      items: filtered.filter(({ order }) => order.status === 'Delivered'),
    },
  ];

  const handleCopy = async (tracking: string, orderId: string) => {
    try {
      await navigator.clipboard.writeText(tracking);
      setCopiedId(orderId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSubmitException = (e: FormEvent) => {
    e.preventDefault();
    if (!exceptionOrder) return;
    onFlagException(exceptionOrder.id, {
      code: exceptionCode,
      note: exceptionNote.trim() || `${exceptionCode} reported on tracking board.`,
    });
    setExceptionOrder(null);
    setExceptionNote('');
  };

  return (
    <div className="space-y-5">
      {/* SLA KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-xs text-slate-500">Active in transit</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
            {summary.activeTransit}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-xs text-slate-500">At risk / Overdue SLA</p>
          <p
            className={`text-2xl font-bold tabular-nums mt-0.5 ${
              summary.atRiskOrOverdue > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {summary.atRiskOrOverdue}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-xs text-slate-500">Open exceptions</p>
          <p
            className={`text-2xl font-bold tabular-nums mt-0.5 ${
              summary.openExceptions > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {summary.openExceptions}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <p className="text-xs text-slate-500">On-time delivery rate</p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
            {summary.onTimePct}%
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full overflow-x-auto">
        {(
          [
            ['all', 'All shipments'],
            ['active', `In transit (${summary.activeTransit})`],
            ['at_risk', `At risk / Overdue (${summary.atRiskOrOverdue})`],
            ['exceptions', `Exceptions (${summary.openExceptions})`],
            ['delivered', `Delivered (${summary.deliveredTotal})`],
          ] as Array<[TrackingTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              activeTab === key
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="tracking-search-input" className="sr-only">
            Search shipments by tracking number, order ID, or customer name
          </label>
          <input
            id="tracking-search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Lookup tracking number, order ID, courier, or city..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          />
        </div>
        <select
          aria-label="Filter by courier"
          value={courierFilter}
          onChange={(e) => setCourierFilter(e.target.value)}
          className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          {couriers.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? 'All couriers' : c}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by delivery region"
          value={regionFilter}
          onChange={(e) => setRegionFilter(e.target.value as DeliveryRegion | 'All')}
          className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          {(['All', 'Metro Manila', 'Luzon', 'Visayas', 'Mindanao'] as const).map((region) => (
            <option key={region} value={region}>
              {region === 'All' ? 'All regions' : region}
            </option>
          ))}
        </select>
      </div>

      {/* Live Delivery Stage Board */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {stages.map((col) => (
          <section key={col.key} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">{col.title}</h2>
                <p className="text-[11px] text-slate-500">{col.subtitle}</p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                {col.items.length}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {col.items.length === 0 ? (
                <p className="p-5 text-xs text-slate-400 text-center">No orders in this stage</p>
              ) : (
                col.items.map(({ order, sla }) => {
                  const latestEvent = order.trackingHistory[order.trackingHistory.length - 1];
                  const trackLink = safeHttpsHref(order.trackingUrl);
                  const hasOpenException = Boolean(
                    order.trackingException && !order.trackingException.resolvedAt
                  );
                  return (
                    <article
                      key={order.id}
                      className="p-4 space-y-2 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectOrder(order.id)}
                          className="font-mono text-xs font-semibold text-[#0B3B8C] hover:underline"
                        >
                          {order.id}
                        </button>
                        <OrderStatusLabel status={order.status} />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-slate-900">{order.customerName}</p>
                        <p className="text-xs text-slate-500">
                          {order.city} · {order.region}
                        </p>
                      </div>
                      <div className="text-xs text-slate-600">
                        <p className="font-medium text-slate-800">{order.courier}</p>
                        {order.trackingNumber ? (
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span className="font-mono text-slate-600">{order.trackingNumber}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopy(order.trackingNumber, order.id)}
                              aria-label={`Copy tracking number for ${order.id}`}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded"
                            >
                              {copiedId === order.id ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            {trackLink && (
                              <a
                                href={trackLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[#0B3B8C] hover:underline"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        ) : (
                          <p className="text-slate-400 mt-0.5">Tracking number pending</p>
                        )}
                      </div>

                      {/* SLA indicator */}
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span
                          className={`font-semibold ${
                            sla.state === 'Exception'
                              ? 'text-rose-700'
                              : sla.state === 'Overdue'
                                ? 'text-rose-700'
                                : sla.state === 'At Risk'
                                  ? 'text-amber-700'
                                  : sla.state === 'Delivered'
                                    ? 'text-emerald-700'
                                    : 'text-slate-600'
                          }`}
                        >
                          SLA: {sla.state}
                        </span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {formatDurationHours(sla.elapsedHours)} / {formatDurationHours(sla.targetHours)}
                        </span>
                      </div>

                      {hasOpenException && order.trackingException && (
                        <div className="bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1.5 text-[11px] text-rose-800 space-y-0.5">
                          <p className="font-semibold flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            {order.trackingException.code}
                          </p>
                          <p>{order.trackingException.note}</p>
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 truncate">
                          {latestEvent
                            ? `${latestEvent.stage} · ${formatDateTime(latestEvent.timestamp)}`
                            : `ETA: ${order.eta}`}
                        </span>
                        {canUpdateTracking && order.status !== 'Delivered' && (
                          hasOpenException ? (
                            <button
                              type="button"
                              onClick={() => onResolveException(order.id)}
                              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline shrink-0"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Resolve
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setExceptionOrder(order);
                                setExceptionCode('Failed Delivery');
                                setExceptionNote('');
                              }}
                              className="font-medium text-amber-700 hover:underline shrink-0"
                            >
                              Flag issue
                            </button>
                          )
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        ))}
      </div>

      {/* Flag Exception Modal */}
      {exceptionOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitException}
            className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Flag delivery exception · {exceptionOrder.id}
              </h2>
              <button
                type="button"
                onClick={() => setExceptionOrder(null)}
                aria-label="Close exception modal"
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label htmlFor="exc-code" className="block text-xs font-medium text-slate-700 mb-1">
                  Exception reason
                </label>
                <select
                  id="exc-code"
                  value={exceptionCode}
                  onChange={(e) => setExceptionCode(e.target.value as TrackingExceptionInfo['code'])}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Failed Delivery">Failed Delivery</option>
                  <option value="Address Issue">Address Issue</option>
                  <option value="Courier Delay">Courier Delay</option>
                  <option value="Damaged in Transit">Damaged in Transit</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="exc-note" className="block text-xs font-medium text-slate-700 mb-1">
                  Notes (posted automatically to order timeline)
                </label>
                <textarea
                  id="exc-note"
                  rows={3}
                  required
                  value={exceptionNote}
                  onChange={(e) => setExceptionNote(e.target.value)}
                  placeholder="Describe the courier update or next re-attempt date..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExceptionOrder(null)}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800"
              >
                Log exception
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

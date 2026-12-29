import { useMemo, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import { DeliveryRegion, Order } from '../types/portal';
import { formatDateTime } from '../utils/portalLogic';
import { OrderStatusLabel } from './StatusText';

interface TrackingViewProps {
  orders: Order[];
  onInspectOrder: (orderId: string) => void;
}

export function TrackingView({ orders, onInspectOrder }: TrackingViewProps) {
  const [query, setQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState<DeliveryRegion | 'All'>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const trackedOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (regionFilter !== 'All' && order.region !== regionFilter) return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.trackingNumber.toLowerCase().includes(q) ||
        order.courier.toLowerCase().includes(q) ||
        order.city.toLowerCase().includes(q)
      );
    });
  }, [orders, query, regionFilter]);

  const stages = [
    {
      key: 'staging',
      title: 'Awaiting dispatch',
      subtitle: 'Pending confirmation or hub staging',
      items: trackedOrders.filter((o) => o.status === 'Pending' || o.status === 'Processing'),
    },
    {
      key: 'transit',
      title: 'In transit',
      subtitle: 'Out with Uratex Fleet or partner courier',
      items: trackedOrders.filter((o) => o.status === 'Shipped'),
    },
    {
      key: 'delivered',
      title: 'Completed deliveries',
      subtitle: 'Signed & received by customer',
      items: trackedOrders.filter((o) => o.status === 'Delivered'),
    },
    {
      key: 'exceptions',
      title: 'Returns & cancelled',
      subtitle: 'Requires refund or replacement review',
      items: trackedOrders.filter((o) => o.status === 'Returned' || o.status === 'Cancelled'),
    },
  ];

  const handleCopy = async (tracking: string, orderId: string) => {
    try {
      await navigator.clipboard.writeText(tracking);
      setCopiedId(orderId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row gap-3">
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
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(['All', 'Metro Manila', 'Luzon', 'Visayas', 'Mindanao'] as const).map((region) => (
            <button
              key={region}
              type="button"
              onClick={() => setRegionFilter(region)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                regionFilter === region ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {region}
            </button>
          ))}
        </div>
      </div>

      {/* Live Delivery Stage Board */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {stages.map((col) => (
          <section key={col.key} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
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
                col.items.map((order) => {
                  const latestEvent = order.trackingHistory[order.trackingHistory.length - 1];
                  return (
                    <article key={order.id} className="p-4 space-y-2 hover:bg-slate-50/70 transition-colors">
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
                          <div className="flex items-center gap-1.5 mt-0.5">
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
                          </div>
                        ) : (
                          <p className="text-slate-400 mt-0.5">Tracking number pending</p>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-100">
                        <p className="text-[11px] font-medium text-slate-700">ETA: {order.eta}</p>
                        {latestEvent && (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {latestEvent.stage} · {formatDateTime(latestEvent.timestamp)}
                          </p>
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
    </div>
  );
}

import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { InquiryTicket, InventoryItem, Order, PortalView } from '../types/portal';
import {
  buildDailyOrderSeries,
  calculateDashboardKpis,
  formatPhp,
  formatShortDate,
  getStockHealth,
} from '../utils/portalLogic';
import { OrderStatusLabel, PriorityLabel, StockHealthLabel } from './StatusText';

interface OverviewViewProps {
  orders: Order[];
  inquiries: InquiryTicket[];
  inventory: InventoryItem[];
  onNavigate: (view: PortalView) => void;
  onSelectOrder: (orderId: string) => void;
  onSelectTicket: (ticketId: string) => void;
}

export function OverviewView({
  orders,
  inquiries,
  inventory,
  onNavigate,
  onSelectOrder,
  onSelectTicket,
}: OverviewViewProps) {
  const kpis = useMemo(
    () => calculateDashboardKpis(orders, inquiries, inventory),
    [orders, inquiries, inventory]
  );

  const trendData = useMemo(() => buildDailyOrderSeries(orders, 7), [orders]);

  const priorityOrders = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'Pending' || o.status === 'Processing' || o.status === 'Shipped')
        .slice(0, 6),
    [orders]
  );

  const openTickets = useMemo(
    () =>
      inquiries
        .filter((t) => t.status !== 'Resolved')
        .sort((a, b) => {
          const rank = { Urgent: 0, High: 1, Normal: 2, Low: 3 };
          return rank[a.priority] - rank[b.priority];
        })
        .slice(0, 5),
    [inquiries]
  );

  const lowStockItems = useMemo(
    () =>
      inventory
        .filter((item) => getStockHealth(item) !== 'In Stock')
        .sort((a, b) => a.onHand - b.onHand)
        .slice(0, 5),
    [inventory]
  );

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section aria-label="Key operational metrics" className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="text-left p-5 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B3B8C]"
        >
          <p className="text-xs font-medium text-slate-500">Orders to fulfill</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {kpis.openOrders}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.inTransitOrders} in transit · {kpis.fulfillmentRate}% fulfillment rate
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inquiries')}
          className="text-left p-5 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B3B8C]"
        >
          <p className="text-xs font-medium text-slate-500">Open inquiries</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {kpis.openInquiries}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.urgentInquiries} urgent/high · {kpis.avgResolutionHours}h avg resolution
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left p-5 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B3B8C]"
        >
          <p className="text-xs font-medium text-slate-500">Low & out-of-stock SKUs</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {kpis.lowStockSkus}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.outOfStockSkus} out of stock · {kpis.totalUnitsOnHand} units on hand
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('analytics')}
          className="text-left p-5 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B3B8C]"
        >
          <p className="text-xs font-medium text-slate-500">Active order value</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {formatPhp(kpis.grossRevenuePhp)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Excludes cancelled · {orders.length} tracked orders
          </p>
        </button>
      </section>

      {/* Main Split: 7-Day Order Velocity Chart + Urgent Inquiry Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
        <section className="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Daily order volume</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Last 7 days across uratex-philippines.myshopify.com
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0B3B8C] hover:underline whitespace-nowrap shrink-0"
            >
              View analytics
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 min-h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="uratexOrdersGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0B3B8C" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#0B3B8C" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="dateLabel"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #CBD5E1',
                    fontSize: 12,
                    boxShadow: '0 4px 12px rgba(15,23,42,0.06)',
                  }}
                  formatter={(value, name) =>
                    name === 'orders' ? [value, 'Orders'] : [formatPhp(Number(value)), 'Revenue']
                  }
                />
                <Area
                  type="monotone"
                  dataKey="orders"
                  stroke="#0B3B8C"
                  strokeWidth={2}
                  fill="url(#uratexOrdersGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Priority inquiries</h2>
              <p className="text-xs text-slate-500 mt-0.5">Tickets awaiting team response</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inquiries')}
              className="text-xs font-medium text-[#0B3B8C] hover:underline whitespace-nowrap shrink-0"
            >
              Open inbox
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {openTickets.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">All inquiries are resolved.</div>
            ) : (
              openTickets.map((ticket) => (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => onSelectTicket(ticket.id)}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B3B8C]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-mono text-slate-700">{ticket.id}</span>
                    <PriorityLabel priority={ticket.priority} />
                  </div>
                  <p className="text-sm font-medium text-slate-900 mt-1 line-clamp-1">{ticket.subject}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {ticket.customerName} · {ticket.channel} · {ticket.assignee}
                  </p>
                </button>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Bottom Split: Active Order Fulfillment + Low Stock Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Orders needing attention</h2>
              <p className="text-xs text-slate-500 mt-0.5">Recent pending, processing, and in-transit orders</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-[#0B3B8C] hover:underline whitespace-nowrap shrink-0"
            >
              Manage all orders
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="text-left px-5 py-2.5">Order</th>
                  <th className="text-left px-3 py-2.5">Customer</th>
                  <th className="text-left px-3 py-2.5">Hub / Region</th>
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-right px-5 py-2.5">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {priorityOrders.map((order) => (
                  <tr
                    key={order.id}
                    onClick={() => onSelectOrder(order.id)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-3">
                      <span className="font-mono text-xs font-medium text-[#0B3B8C]">{order.id}</span>
                      <div className="text-xs text-slate-500">{formatShortDate(order.createdAt)}</div>
                    </td>
                    <td className="px-3 py-3 text-slate-900 font-medium whitespace-nowrap">
                      {order.customerName}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {order.city} · {order.region}
                    </td>
                    <td className="px-3 py-3">
                      <OrderStatusLabel status={order.status} />
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatPhp(order.totalPhp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Restock alerts</h2>
              <p className="text-xs text-slate-500 mt-0.5">SKUs at or below reorder threshold</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-[#0B3B8C] hover:underline whitespace-nowrap shrink-0"
            >
              Inventory
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {lowStockItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">All SKUs are healthy.</div>
            ) : (
              lowStockItems.map((item) => (
                <div key={item.sku} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500 truncate">
                      <span className="font-mono">{item.sku}</span> · {item.warehouse}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                      {item.onHand} left
                    </p>
                    <StockHealthLabel health={getStockHealth(item)} />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import { CS_AGENTS } from '../data/seedData';
import { InquiryTicket, InventoryItem, Order } from '../types/portal';
import {
  buildCsvDocument,
  buildDailyOrderSeries,
  buildInventoryCategoryStats,
  buildRegionalOrderBreakdown,
  calculateDashboardKpis,
  formatPhp,
  triggerCsvDownload,
} from '../utils/portalLogic';

interface AnalyticsViewProps {
  orders: Order[];
  inquiries: InquiryTicket[];
  inventory: InventoryItem[];
}

export function AnalyticsView({ orders, inquiries, inventory }: AnalyticsViewProps) {
  const [rangeDays, setRangeDays] = useState<7 | 30 | 90>(30);

  const kpis = useMemo(
    () => calculateDashboardKpis(orders, inquiries, inventory),
    [orders, inquiries, inventory]
  );

  const dailyVolumeSeries = useMemo(
    () => buildDailyOrderSeries(orders, rangeDays),
    [orders, rangeDays]
  );

  const avgDailyOrders = useMemo(() => {
    if (dailyVolumeSeries.length === 0) return 0;
    const sum = dailyVolumeSeries.reduce((acc, pt) => acc + pt.orders, 0);
    return Math.round(sum / dailyVolumeSeries.length);
  }, [dailyVolumeSeries]);

  const inventoryCategories = useMemo(
    () => buildInventoryCategoryStats(inventory),
    [inventory]
  );

  const regionalBreakdown = useMemo(
    () => buildRegionalOrderBreakdown(orders),
    [orders]
  );

  const agentStats = useMemo(() => {
    return CS_AGENTS.map((agent) => {
      const assigned = inquiries.filter((t) => t.assignee === agent);
      const resolved = assigned.filter((t) => t.status === 'Resolved');
      const open = assigned.length - resolved.length;
      return {
        agent,
        total: assigned.length,
        open,
        resolved: resolved.length,
        resolutionPct: assigned.length > 0 ? Math.round((resolved.length / assigned.length) * 100) : 0,
      };
    });
  }, [inquiries]);

  const handleExportReport = () => {
    const csv = buildCsvDocument(
      ['Period Date', 'Daily Orders', 'Gross Revenue (PHP)'],
      dailyVolumeSeries.map((pt) => [pt.isoDate, pt.orders, pt.revenuePhp])
    );
    triggerCsvDownload(`uratex-analytics-${rangeDays}d-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {([7, 30, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setRangeDays(days)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                rangeDays === days ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Last {days} days
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Print report
          </button>
          <button
            type="button"
            onClick={handleExportReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Required KPI Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200 rounded-lg">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Average resolution time</p>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {kpis.avgResolutionHours} hrs
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Target SLA: under 8.0 hrs
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Avg. daily order volume</p>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {avgDailyOrders}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Per interval over {rangeDays} days
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Current Uratex stock</p>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {kpis.totalUnitsOnHand} units
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.lowStockSkus} SKUs need attention
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Fulfillment completion</p>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {kpis.fulfillmentRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.deliveredOrders} delivered orders
          </p>
        </div>
      </section>

      {/* Main Analytics Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Daily order volume</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Store order throughput across last {rangeDays} days
            </p>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyVolumeSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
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
                  }}
                  formatter={(value, name) =>
                    name === 'orders' ? [value, 'Orders'] : [formatPhp(Number(value)), 'Revenue']
                  }
                />
                <Bar dataKey="orders" fill="#0B3B8C" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Current inventory stock levels by product line
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Units on hand vs reserved across all Uratex hubs
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0B3B8C]" aria-hidden="true" />
                Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#93C5FD]" aria-hidden="true" />
                Reserved
              </span>
            </div>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={inventoryCategories}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 20, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={130}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #CBD5E1',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="available" name="Available" stackId="a" fill="#0B3B8C" radius={[0, 0, 0, 0]} barSize={20} />
                <Bar dataKey="reserved" name="Reserved" stackId="a" fill="#93C5FD" radius={[0, 4, 4, 0]} barSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Tables: Regional Demand + CS Agent Resolution Performance */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Active orders by region</h2>
            <p className="text-xs text-slate-500 mt-0.5">Tracked non-cancelled Shopify volume</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="text-left px-5 py-2.5">Region</th>
                  <th className="text-right px-3 py-2.5">Orders</th>
                  <th className="text-right px-5 py-2.5">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {regionalBreakdown.map((row) => (
                  <tr key={row.region}>
                    <td className="px-5 py-3 font-medium text-slate-900">{row.region}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {row.orders}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatPhp(row.revenuePhp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Customer service workload</h2>
            <p className="text-xs text-slate-500 mt-0.5">Ticket assignments and completion ratio</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="text-left px-5 py-2.5">Agent</th>
                  <th className="text-right px-3 py-2.5">Open</th>
                  <th className="text-right px-3 py-2.5">Resolved</th>
                  <th className="text-right px-5 py-2.5">Close rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agentStats.map((row) => (
                  <tr key={row.agent}>
                    <td className="px-5 py-3 font-medium text-slate-900">{row.agent}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {row.open}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums">
                      {row.resolved}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {row.resolutionPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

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
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { CS_AGENTS } from '../data/seedData';
import { InquiryTicket, InventoryItem, Order, RmaClaim } from '../types/portal';
import {
  buildCourierRegionSla,
  buildCsvDocument,
  buildDailyOrderSeries,
  buildInventoryCategoryStats,
  buildRegionalOrderBreakdown,
  buildShiftSummaryCsv,
  buildSkuReorderForecast,
  buildTicketBreakdowns,
  calculateDashboardKpis,
  calculateOrderFulfillmentAnalytics,
  formatDurationHours,
  formatPhp,
  formatShortDate,
  triggerCsvDownload,
} from '../utils/portalLogic';

interface AnalyticsViewProps {
  orders: Order[];
  inquiries: InquiryTicket[];
  inventory: InventoryItem[];
  rmaClaims: RmaClaim[];
  onInspectOrder?: (orderId: string) => void;
}

export function AnalyticsView({
  orders,
  inquiries,
  inventory,
  rmaClaims,
  onInspectOrder,
}: AnalyticsViewProps) {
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

  const courierSla = useMemo(() => buildCourierRegionSla(orders), [orders]);

  const reorderForecast = useMemo(
    () => buildSkuReorderForecast(inventory, orders),
    [inventory, orders]
  );

  const ticketBreakdowns = useMemo(
    () => buildTicketBreakdowns(inquiries),
    [inquiries]
  );

  const fulfillmentAnalytics = useMemo(
    () => calculateOrderFulfillmentAnalytics(orders, inquiries),
    [orders, inquiries]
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

  const handleExportShiftSummary = () => {
    const csv = buildShiftSummaryCsv(
      orders,
      inquiries,
      inventory,
      rmaClaims,
      new Date().toISOString()
    );
    triggerCsvDownload(`uratex-cs-shift-summary-${new Date().toISOString().slice(0, 10)}.csv`, csv);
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportShiftSummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B3B8C] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export CS shift summary
          </button>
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
          <p className="mt-1 text-xs text-slate-500">Target SLA: under 8.0 hrs</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Avg. daily order volume</p>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {avgDailyOrders}
          </p>
          <p className="mt-1 text-xs text-slate-500">Per interval over {rangeDays} days</p>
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
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyVolumeSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="dateLabel" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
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
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={inventoryCategories}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 20, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="category" width={130} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                <Bar dataKey="available" name="Available" stackId="a" fill="#0B3B8C" barSize={20} />
                <Bar dataKey="reserved" name="Reserved" stackId="a" fill="#93C5FD" radius={[0, 4, 4, 0]} barSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Ticket Volume Breakdown by Channel & Category */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Ticket volume by channel</h2>
            <p className="text-xs text-slate-500 mt-0.5">Distribution of CS inquiries across PH support channels</p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ticketBreakdowns.byChannel} margin={{ top: 4, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="channel" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                <Bar dataKey="count" name="Tickets" fill="#0284C7" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Ticket volume by category</h2>
            <p className="text-xs text-slate-500 mt-0.5">Root drivers behind customer inquiries</p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={ticketBreakdowns.byCategory}
                layout="vertical"
                margin={{ top: 4, right: 18, left: 20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="category" width={132} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                <Bar dataKey="count" name="Tickets" fill="#0B3B8C" radius={[0, 4, 4, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* SKU Sell-Through Speed & Reorder Date Forecasting */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">SKU sell-through speed & reorder forecast</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Projected days of cover based on trailing velocity targeting 30 days of hub stock
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="text-left px-5 py-2.5">SKU / Product</th>
                <th className="text-left px-3 py-2.5">Hub</th>
                <th className="text-right px-3 py-2.5">Available</th>
                <th className="text-right px-3 py-2.5">Units / day</th>
                <th className="text-right px-3 py-2.5">Days left</th>
                <th className="text-left px-3 py-2.5">Est. stockout</th>
                <th className="text-right px-3 py-2.5">Suggested reorder</th>
                <th className="text-left px-5 py-2.5">Priority</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reorderForecast.slice(0, 8).map((row) => (
                <tr key={row.sku} className="hover:bg-slate-50">
                  <td className="px-5 py-2.5">
                    <p className="text-xs font-medium text-slate-900">{row.name}</p>
                    <p className="text-[11px] font-mono text-slate-500">{row.sku}</p>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">{row.warehouse}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-800">{row.available}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">{row.dailyVelocity}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">{row.daysRemaining}d</td>
                  <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                    {row.daysRemaining === 0 ? 'Out now' : formatShortDate(row.stockoutDateIso)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-[#0B3B8C]">
                    +{row.recommendedReorderQty}
                  </td>
                  <td className="px-5 py-2.5 text-xs font-semibold whitespace-nowrap">
                    <span
                      className={
                        row.urgency === 'Immediate'
                          ? 'text-rose-700'
                          : row.urgency === 'Soon'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }
                    >
                      {row.urgency}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tables: Courier Delivery SLA by PH Region + Regional Demand + CS Workload */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Courier delivery SLA by PH region</h2>
            <p className="text-xs text-slate-500 mt-0.5">Average transit days and on-time percentage vs regional target</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="text-left px-5 py-2.5">Region</th>
                  <th className="text-right px-3 py-2.5">Shipments</th>
                  <th className="text-right px-3 py-2.5">Avg days</th>
                  <th className="text-right px-3 py-2.5">Target</th>
                  <th className="text-right px-5 py-2.5">On-time %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {courierSla.map((row) => {
                  const rev = regionalBreakdown.find((r) => r.region === row.region)?.revenuePhp || 0;
                  return (
                    <tr key={row.region}>
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900 text-xs">{row.region}</p>
                        <p className="text-[11px] font-mono text-slate-500 tabular-nums">{formatPhp(rev)}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-700">{row.shipments}</td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-900">{row.avgDays}d</td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-500">≤ {row.targetDays}d</td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                        <span className={row.onTimePct >= 90 ? 'text-emerald-700' : 'text-amber-700'}>
                          {row.onTimePct}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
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
                    <td className="px-5 py-3 font-medium text-slate-900 text-xs">{row.agent}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">{row.open}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums">{row.resolved}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">{row.resolutionPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* CS Order Response Time & Fulfillment Speed Analytics */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            CS response time &amp; order fulfillment speed
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Measures how fast customer service responds to orders and how long it takes to fulfill them
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Avg time to first CS response</p>
            <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
              {formatDurationHours(fulfillmentAnalytics.avgFirstResponseHours)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Median {formatDurationHours(fulfillmentAnalytics.medianFirstResponseHours)} ·{' '}
              {fulfillmentAnalytics.measuredResponseCount} orders
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Avg time to fulfill</p>
            <p className="text-2xl font-bold text-[#0B3B8C] font-mono tabular-nums mt-1">
              {formatDurationHours(fulfillmentAnalytics.avgFulfillHours)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Median {formatDurationHours(fulfillmentAnalytics.medianFulfillHours)} ·{' '}
              {fulfillmentAnalytics.measuredFulfilledCount} fulfilled
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Fulfilled within 24 hours</p>
            <p className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
              {fulfillmentAnalytics.within24hPct}%
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Target ≥ 80%</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Unfulfilled waiting queue</p>
            <p className="text-2xl font-bold text-amber-700 font-mono tabular-nums mt-1">
              {fulfillmentAnalytics.slowestOpen.length}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {fulfillmentAnalytics.slowestOpen.filter((o) => o.isOverdue).length} past SLA target
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Distribution Buckets */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Time-to-fulfill distribution</h3>
              <p className="text-xs text-slate-500">Share of fulfilled orders by turnaround bucket</p>
            </div>
            <div className="space-y-2.5">
              {fulfillmentAnalytics.buckets.map((bucket) => (
                <div key={bucket.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{bucket.label}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {bucket.count} ({bucket.pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0B3B8C] rounded-full"
                      style={{ width: `${Math.max(bucket.count > 0 ? 4 : 0, bucket.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Regional fulfillment speed */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Response &amp; fulfill speed by region</h3>
              <p className="text-xs text-slate-500">Average hours from order placed</p>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-5 py-2.5">Region</th>
                  <th className="text-right px-3 py-2.5">Fulfilled</th>
                  <th className="text-right px-3 py-2.5">Avg Response</th>
                  <th className="text-right px-5 py-2.5">Avg Fulfill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fulfillmentAnalytics.byRegion.map((row) => (
                  <tr key={row.region}>
                    <td className="px-5 py-2.5 font-medium text-slate-900">{row.region}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {row.fulfilledCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {formatDurationHours(row.avgFirstResponseHours)}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatDurationHours(row.avgFulfillHours)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* CS Agent handling scorecard */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Order handling by CS agent / team</h3>
              <p className="text-xs text-slate-500">Tracked from order comments, notes, and fulfillments</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <tr>
                    <th className="text-left px-5 py-2.5">Agent / Team</th>
                    <th className="text-right px-3 py-2.5">Fulfilled</th>
                    <th className="text-right px-3 py-2.5">Avg Response</th>
                    <th className="text-right px-5 py-2.5">Avg Fulfill</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fulfillmentAnalytics.byAgent.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-6 text-center text-slate-400">
                        No fulfillment activity recorded yet.
                      </td>
                    </tr>
                  ) : (
                    fulfillmentAnalytics.byAgent.map((row) => (
                      <tr key={row.agent}>
                        <td className="px-5 py-2.5 font-medium text-slate-900">{row.agent}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {row.fulfilledCount}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {formatDurationHours(row.avgFirstResponseHours)}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatDurationHours(row.avgFulfillHours)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Slowest unfulfilled open orders */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Oldest unfulfilled orders</h3>
              <p className="text-xs text-slate-500">Orders waiting longest for dispatch</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <tr>
                    <th className="text-left px-5 py-2.5">Order</th>
                    <th className="text-left px-3 py-2.5">Region</th>
                    <th className="text-right px-3 py-2.5">Waiting</th>
                    <th className="text-right px-5 py-2.5">SLA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fulfillmentAnalytics.slowestOpen.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-6 text-center text-emerald-700">
                        All orders are fulfilled.
                      </td>
                    </tr>
                  ) : (
                    fulfillmentAnalytics.slowestOpen.map((row) => (
                      <tr key={row.orderId}>
                        <td className="px-5 py-2.5">
                          {onInspectOrder ? (
                            <button
                              type="button"
                              onClick={() => onInspectOrder(row.orderId)}
                              className="font-mono font-semibold text-[#0B3B8C] hover:underline"
                            >
                              {row.orderId}
                            </button>
                          ) : (
                            <span className="font-mono font-semibold text-slate-900">{row.orderId}</span>
                          )}
                          <p className="text-[11px] text-slate-500">{row.customerName}</p>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{row.region}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {formatDurationHours(row.waitingHours)}
                        </td>
                        <td
                          className={`px-5 py-2.5 text-right font-semibold ${
                            row.isOverdue ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        >
                          {row.isOverdue ? 'Overdue' : `≤ ${formatDurationHours(row.targetHours)}`}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

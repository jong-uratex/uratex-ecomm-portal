import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Search } from 'lucide-react';
import { buildSalesRevenueReport } from '../../utils/analyticsReports';
import { formatPhp } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard, ReportTableCard, TablePagination } from './ReportUi';

interface SalesRevenueReportProps {
  data: ReturnType<typeof buildSalesRevenueReport>;
}

const PAGE_SIZE = 15;

export function SalesRevenueReport({ data }: SalesRevenueReportProps) {
  const [skuSearch, setSkuSearch] = useState('');
  const [sortBy, setSortBy] = useState<'revenue' | 'units' | 'orders'>('revenue');
  const [page, setPage] = useState(1);

  const filteredProducts = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    const list = q
      ? data.products.filter(
          (p) => p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
        )
      : data.products;
    return [...list].sort((a, b) => {
      if (sortBy === 'units') return b.unitsSold - a.unitsSold;
      if (sortBy === 'orders') return b.orderCount - a.orderCount;
      return b.grossRevenuePhp - a.grossRevenuePhp;
    });
  }, [data.products, skuSearch, sortBy]);

  const pageRows = filteredProducts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Gross revenue',
            value: formatPhp(data.grossRevenuePhp),
            subtext: `${data.validOrdersCount.toLocaleString('en-US')} active orders`,
          },
          {
            label: 'Net revenue',
            value: formatPhp(data.netRevenuePhp),
            subtext: `Refunds: ${formatPhp(data.refundedPhp)} (${data.refundRatePct}%)`,
            tone: 'brand',
          },
          {
            label: 'Average order value',
            value: formatPhp(data.avgOrderValuePhp),
            subtext: `${data.unitsSold.toLocaleString('en-US')} total units sold`,
          },
          {
            label: 'VAT & shipping',
            value: formatPhp(data.taxCollectedPhp),
            subtext: `Shipping fees: ${formatPhp(data.shippingRevenuePhp)}`,
          },
          {
            label: 'Cancellation rate',
            value: `${data.cancelRatePct}%`,
            subtext: `${data.cancelledOrdersCount} cancelled orders`,
            tone: data.cancelRatePct > 10 ? 'warning' : 'default',
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <ReportCard
          title="Gross vs net revenue trend"
          subtitle={`Grouped automatically by ${data.granularity}`}
          className="xl:col-span-2"
        >
          {data.timeSeries.length === 0 ? (
            <EmptyChartState />
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.timeSeries} margin={{ top: 10, right: 12, left: 6, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `₱${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
                    formatter={(val, name) => [
                      formatPhp(Number(val)),
                      name === 'grossRevenuePhp' ? 'Gross revenue' : 'Net revenue',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="grossRevenuePhp"
                    stroke="#93C5FD"
                    fill="#DBEAFE"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="netRevenuePhp"
                    stroke="#0B3B8C"
                    fill="#0B3B8C"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>

        <ReportCard title="Order volume by region" subtitle="Active non-cancelled orders">
          {data.byRegion.every((r) => r.orders === 0) ? (
            <EmptyChartState />
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.byRegion}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `₱${Math.round(Number(v) / 1000)}k`}
                  />
                  <YAxis type="category" dataKey="region" width={92} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
                    formatter={(v) => [formatPhp(Number(v)), 'Revenue']}
                  />
                  <Bar dataKey="revenuePhp" fill="#0B3B8C" radius={[0, 4, 4, 0]} barSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>
      </div>

      {/* Year comparison + Payment methods + Sales channels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ReportTableCard title="Annual performance" subtitle="Year-over-year summary in current scope">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-4 py-2.5">Year</th>
                  <th className="text-right px-3 py-2.5">Orders</th>
                  <th className="text-right px-3 py-2.5">AOV</th>
                  <th className="text-right px-4 py-2.5">Net rev</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byYear.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-400">No data</td>
                  </tr>
                ) : (
                  data.byYear.map((row) => (
                    <tr key={row.year} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{row.year}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.orders.toLocaleString('en-US')}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{formatPhp(row.aovPhp)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0B3B8C]">{formatPhp(row.netRevenuePhp)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </ReportTableCard>

        <ReportTableCard title="Payment methods" subtitle="Share of gross revenue">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-4 py-2.5">Method</th>
                  <th className="text-right px-3 py-2.5">Orders</th>
                  <th className="text-right px-3 py-2.5">Share</th>
                  <th className="text-right px-4 py-2.5">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byPaymentMethod.map((row) => (
                  <tr key={row.method} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{row.method}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.orders}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{row.sharePct}%</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">{formatPhp(row.revenuePhp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ReportTableCard>

        <ReportTableCard title="Sales channels & payment status" subtitle="Order sources and settlement breakdown">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-4 py-2.5">Channel</th>
                  <th className="text-right px-3 py-2.5">Orders</th>
                  <th className="text-right px-3 py-2.5">AOV</th>
                  <th className="text-right px-4 py-2.5">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byChannel.map((row) => (
                  <tr key={row.channel} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{row.channel}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.orders}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{formatPhp(row.aovPhp)}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">{row.sharePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/60 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
            {data.byPaymentStatus.map((ps) => (
              <span key={ps.status} className="tabular-nums">
                <strong className="text-slate-800">{ps.status}:</strong> {ps.count} ({formatPhp(ps.amountPhp)})
              </span>
            ))}
          </div>
        </ReportTableCard>
      </div>

      {/* Full Top Products / SKUs Table */}
      <ReportTableCard
        title="Product & SKU revenue breakdown"
        subtitle={`${filteredProducts.length.toLocaleString('en-US')} SKUs sold in selected scope`}
        action={
          <>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={skuSearch}
                onChange={(e) => {
                  setSkuSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search SKU or product..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white w-52 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20"
              />
            </div>
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'revenue' | 'units' | 'orders')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="revenue">Sort: Revenue</option>
              <option value="units">Sort: Units sold</option>
              <option value="orders">Sort: Order count</option>
            </select>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">SKU / Product</th>
                <th className="text-right px-3 py-2.5">Orders</th>
                <th className="text-right px-3 py-2.5">Units sold</th>
                <th className="text-right px-3 py-2.5">Avg unit price</th>
                <th className="text-right px-3 py-2.5">Revenue share</th>
                <th className="text-right px-5 py-2.5">Gross revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    No matching products found.
                  </td>
                </tr>
              ) : (
                pageRows.map((p) => (
                  <tr key={`${p.sku}-${p.name}`} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5">
                      <p className="font-medium text-slate-900">{p.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{p.sku}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{p.orderCount}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 font-semibold">{p.unitsSold}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{formatPhp(p.avgPricePhp)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{p.sharePct}%</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0B3B8C]">{formatPhp(p.grossRevenuePhp)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={page}
          totalItems={filteredProducts.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </ReportTableCard>
    </div>
  );
}

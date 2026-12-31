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
import { Search } from 'lucide-react';
import { buildInventoryForecastReport } from '../../utils/analyticsReports';
import { formatPhp, formatShortDate } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard, ReportTableCard, TablePagination } from './ReportUi';

interface InventoryForecastReportProps {
  data: ReturnType<typeof buildInventoryForecastReport>;
}

const PAGE_SIZE = 20;

export function InventoryForecastReport({ data }: InventoryForecastReportProps) {
  const [search, setSearch] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'All' | 'Immediate' | 'Soon' | 'Healthy'>('All');
  const [hubFilter, setHubFilter] = useState<string>('All');
  const [page, setPage] = useState(1);

  const filteredForecast = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.forecast.filter((row) => {
      if (urgencyFilter !== 'All' && row.urgency !== urgencyFilter) return false;
      if (hubFilter !== 'All' && row.warehouse !== hubFilter) return false;
      if (!q) return true;
      return (
        row.sku.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.warehouse.toLowerCase().includes(q)
      );
    });
  }, [data.forecast, search, urgencyFilter, hubFilter]);

  const pageRows = filteredForecast.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Total stock value',
            value: formatPhp(data.totalStockValuePhp),
            subtext: `${data.totalSkus.toLocaleString('en-US')} SKUs across hubs`,
            tone: 'brand',
          },
          {
            label: 'Units on hand',
            value: data.totalUnitsOnHand.toLocaleString('en-US'),
            subtext: `${data.totalAvailable.toLocaleString('en-US')} available · ${data.totalReserved.toLocaleString('en-US')} reserved`,
          },
          {
            label: 'Low / out of stock',
            value: `${data.lowStockCount + data.outOfStockCount}`,
            subtext: `${data.outOfStockCount} out of stock · ${data.lowStockCount} low`,
            tone: data.outOfStockCount > 0 ? 'danger' : data.lowStockCount > 0 ? 'warning' : 'success',
          },
          {
            label: 'Est. 30-day reorder budget',
            value: formatPhp(data.totalReorderValuePhp),
            subtext: `${data.immediateCount} immediate · ${data.soonCount} soon`,
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ReportCard title="Stock levels by product line" subtitle="Available vs reserved units across all hubs">
          {data.byCategory.length === 0 ? (
            <EmptyChartState />
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byCategory} layout="vertical" margin={{ top: 4, right: 20, left: 20, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="category" width={132} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="available" name="Available" stackId="a" fill="#0B3B8C" barSize={20} />
                  <Bar dataKey="reserved" name="Reserved" stackId="a" fill="#93C5FD" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>

        <ReportTableCard title="Warehouse hub valuation" subtitle="Inventory concentration and restock risk per hub">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-5 py-2.5">Warehouse hub</th>
                  <th className="text-right px-3 py-2.5">SKUs</th>
                  <th className="text-right px-3 py-2.5">On hand</th>
                  <th className="text-right px-3 py-2.5">Low / Out</th>
                  <th className="text-right px-5 py-2.5">Stock value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byHub.map((h) => (
                  <tr key={h.warehouse} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 font-medium text-slate-900">{h.warehouse}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{h.skus}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{h.onHand.toLocaleString('en-US')}</td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${h.lowOrOut > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>
                      {h.lowOrOut}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0B3B8C]">{formatPhp(h.valuePhp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
            {data.byCategory.map((c) => (
              <span key={c.category} className="tabular-nums">
                <strong className="text-slate-800">{c.category}:</strong> {formatPhp(c.valuePhp)}
              </span>
            ))}
          </div>
        </ReportTableCard>
      </div>

      {/* Full SKU Reorder Forecast Table */}
      <ReportTableCard
        title="Full SKU sell-through & reorder forecast"
        subtitle={`${filteredForecast.length.toLocaleString('en-US')} SKUs · targeting 30 days of hub stock cover`}
        action={
          <>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search SKU or product..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white w-52 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20"
              />
            </div>
            <select
              aria-label="Filter urgency"
              value={urgencyFilter}
              onChange={(e) => {
                setUrgencyFilter(e.target.value as 'All' | 'Immediate' | 'Soon' | 'Healthy');
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All priorities</option>
              <option value="Immediate">Immediate ({data.immediateCount})</option>
              <option value="Soon">Soon ({data.soonCount})</option>
              <option value="Healthy">Healthy</option>
            </select>
            <select
              aria-label="Filter warehouse hub"
              value={hubFilter}
              onChange={(e) => {
                setHubFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All hubs</option>
              {data.byHub.map((h) => (
                <option key={h.warehouse} value={h.warehouse}>
                  {h.warehouse}
                </option>
              ))}
            </select>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">SKU / Product</th>
                <th className="text-left px-3 py-2.5">Hub</th>
                <th className="text-right px-3 py-2.5">Available</th>
                <th className="text-right px-3 py-2.5">Units/day</th>
                <th className="text-right px-3 py-2.5">Days left</th>
                <th className="text-left px-3 py-2.5">Est. stockout</th>
                <th className="text-right px-3 py-2.5">Reorder qty</th>
                <th className="text-right px-3 py-2.5">Est. cost</th>
                <th className="text-left px-5 py-2.5">Priority</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-slate-400">
                    No SKUs match your filters.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr key={row.sku} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5">
                      <p className="font-medium text-slate-900">{row.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{row.sku}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{row.warehouse}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800">{row.available}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.dailyVelocity}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">{row.daysRemaining}d</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                      {row.daysRemaining === 0 ? 'Out now' : formatShortDate(row.stockoutDateIso)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0B3B8C]">+{row.recommendedReorderQty}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{formatPhp(row.reorderValuePhp)}</td>
                    <td className="px-5 py-2.5 font-semibold whitespace-nowrap">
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
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={page}
          totalItems={filteredForecast.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </ReportTableCard>
    </div>
  );
}

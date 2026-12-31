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
import { buildCustomerInsightsReport } from '../../utils/analyticsReports';
import { formatPhp, formatShortDate } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard, ReportTableCard, TablePagination } from './ReportUi';

interface CustomerInsightsReportProps {
  data: ReturnType<typeof buildCustomerInsightsReport>;
}

const PAGE_SIZE = 20;

export function CustomerInsightsReport({ data }: CustomerInsightsReportProps) {
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<'all' | 'vip' | 'repeat' | 'issues'>('all');
  const [page, setPage] = useState(1);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.customers.filter((c) => {
      if (segment === 'vip' && !c.isVip) return false;
      if (segment === 'repeat' && c.orders < 2) return false;
      if (segment === 'issues' && !c.repeatIssue) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.region.toLowerCase().includes(q)
      );
    });
  }, [data.customers, search, segment]);

  const pageRows = filteredCustomers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Unique buyers',
            value: data.totalBuyers.toLocaleString('en-US'),
            subtext: `${data.vipCount} VIP accounts`,
          },
          {
            label: 'Repeat customer rate',
            value: `${data.repeatRatePct}%`,
            subtext: `${data.repeatBuyersCount} repeat · ${data.singleBuyersCount} one-time`,
            tone: 'success',
          },
          {
            label: 'Repeat revenue share',
            value: `${data.repeatRevenueSharePct}%`,
            subtext: formatPhp(data.repeatRevenuePhp),
            tone: 'brand',
          },
          {
            label: 'Average LTV',
            value: formatPhp(data.avgLtvPhp),
            subtext: `${data.avgOrdersPerCustomer} orders / buyer`,
          },
          {
            label: 'Repeat-issue flag',
            value: data.repeatIssueCount,
            subtext: '≥ 2 tickets or ≥ 1 RMA claim',
            tone: data.repeatIssueCount > 0 ? 'warning' : 'success',
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ReportCard title="Customer lifetime value (LTV) tiers" subtitle="Number of buyers per net-spend bracket">
          {data.totalBuyers === 0 ? (
            <EmptyChartState />
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.ltvTiers} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="tier" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
                    formatter={(val, name) =>
                      name === 'customers' ? [`${val} buyers`, 'Customers'] : [formatPhp(Number(val)), 'Revenue']
                    }
                  />
                  <Bar dataKey="customers" name="customers" fill="#0B3B8C" radius={[4, 4, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>

        <ReportTableCard title="Customer density by PH region" subtitle="Buyer concentration, repeat rate, and average LTV">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-5 py-2.5">Region</th>
                  <th className="text-right px-3 py-2.5">Buyers</th>
                  <th className="text-right px-3 py-2.5">Repeat</th>
                  <th className="text-right px-3 py-2.5">Avg LTV</th>
                  <th className="text-right px-5 py-2.5">Net spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byRegion.map((r) => (
                  <tr key={r.region} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 font-medium text-slate-900">{r.region}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{r.customers}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{r.repeatCustomers}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{formatPhp(r.avgLtvPhp)}</td>
                    <td className="px-5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0B3B8C]">{formatPhp(r.revenuePhp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ReportTableCard>
      </div>

      {/* Full Customer Ranking Table */}
      <ReportTableCard
        title="Full customer value & retention table"
        subtitle={`${filteredCustomers.length.toLocaleString('en-US')} customer(s) in current segment`}
        action={
          <>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'vip', label: 'VIP' },
                  { id: 'repeat', label: 'Repeat' },
                  { id: 'issues', label: 'Repeat issue' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSegment(opt.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md ${
                    segment === opt.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, email, city..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white w-52 focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20"
              />
            </div>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">Customer</th>
                <th className="text-left px-3 py-2.5">Location</th>
                <th className="text-right px-3 py-2.5">Orders</th>
                <th className="text-right px-3 py-2.5">Tickets</th>
                <th className="text-right px-3 py-2.5">RMAs</th>
                <th className="text-left px-3 py-2.5">Last order</th>
                <th className="text-left px-3 py-2.5">Flag</th>
                <th className="text-right px-5 py-2.5">Net spend (LTV)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center text-slate-400">
                    No customers match your filters.
                  </td>
                </tr>
              ) : (
                pageRows.map((c) => (
                  <tr key={c.email || c.name} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5">
                      <p className="font-medium text-slate-900">{c.name}</p>
                      <p className="text-[11px] text-slate-500">{c.email}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{c.city} · {c.region}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">{c.orders}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{c.tickets}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{c.rmas}</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                      {c.lastOrderDate ? formatShortDate(c.lastOrderDate) : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-semibold whitespace-nowrap">
                      {c.repeatIssue ? (
                        <span className="text-amber-700">Repeat issue</span>
                      ) : c.isVip ? (
                        <span className="text-[#0B3B8C]">VIP</span>
                      ) : (
                        <span className="text-slate-400 font-normal">—</span>
                      )}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0B3B8C]">
                      {formatPhp(c.netSpendPhp)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={page}
          totalItems={filteredCustomers.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </ReportTableCard>
    </div>
  );
}

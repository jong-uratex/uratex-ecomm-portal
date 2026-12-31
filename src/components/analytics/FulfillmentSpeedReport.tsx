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
import { buildFulfillmentSpeedReport } from '../../utils/analyticsReports';
import { formatDurationHours, formatPhp, formatShortDate } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard, ReportTableCard, TablePagination } from './ReportUi';

interface FulfillmentSpeedReportProps {
  data: ReturnType<typeof buildFulfillmentSpeedReport>;
  onInspectOrder?: (orderId: string) => void;
}

const PAGE_SIZE = 15;

export function FulfillmentSpeedReport({ data, onInspectOrder }: FulfillmentSpeedReportProps) {
  const [queueSearch, setQueueSearch] = useState('');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [page, setPage] = useState(1);

  const overdueCount = useMemo(
    () => data.fullOpenQueue.filter((q) => q.isOverdue).length,
    [data.fullOpenQueue]
  );

  const filteredQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return data.fullOpenQueue.filter((row) => {
      if (onlyOverdue && !row.isOverdue) return false;
      if (!q) return true;
      return (
        row.orderId.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q) ||
        row.city.toLowerCase().includes(q) ||
        row.courier.toLowerCase().includes(q)
      );
    });
  }, [data.fullOpenQueue, queueSearch, onlyOverdue]);

  const pageRows = filteredQueue.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Avg first CS response',
            value: formatDurationHours(data.avgFirstResponseHours),
            subtext: `Median ${formatDurationHours(data.medianFirstResponseHours)} · ${data.measuredResponseCount} orders`,
          },
          {
            label: 'Avg time to fulfill',
            value: formatDurationHours(data.avgFulfillHours),
            subtext: `Median ${formatDurationHours(data.medianFulfillHours)} · ${data.measuredFulfilledCount} fulfilled`,
            tone: 'brand',
          },
          {
            label: 'Fulfilled within 24h',
            value: `${data.within24hPct}%`,
            subtext: 'Operational target ≥ 80%',
            tone: data.within24hPct >= 80 ? 'success' : 'warning',
          },
          {
            label: 'Open waiting queue',
            value: data.fullOpenQueue.length,
            subtext: `${overdueCount} past SLA target`,
            tone: overdueCount > 0 ? 'danger' : 'default',
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ReportCard title="Time-to-fulfill distribution" subtitle="Hours from order placed to fulfillment">
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.buckets} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                <Bar dataKey="count" name="Orders" fill="#0B3B8C" radius={[4, 4, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ReportCard>

        <ReportCard title="First CS response distribution" subtitle="Time until first note, reply, or fulfillment action">
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.responseBuckets} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                <Bar dataKey="count" name="Orders" fill="#0284C7" radius={[4, 4, 0, 0]} maxBarSize={40} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <ReportCard title="Order intake by day of week" subtitle="Peak demand days for staffing plans">
          {data.byDayOfWeek.every((d) => d.orders === 0) ? (
            <EmptyChartState />
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byDayOfWeek} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="orders" name="Orders" fill="#334155" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>

        <ReportTableCard title="Speed by PH region" subtitle="Average CS response & fulfillment turnaround">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-4 py-2.5">Region</th>
                <th className="text-right px-3 py-2.5">Fulfilled</th>
                <th className="text-right px-3 py-2.5">Avg Reply</th>
                <th className="text-right px-4 py-2.5">Avg Fulfill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byRegion.map((row) => (
                <tr key={row.region} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{row.region}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.fulfilledCount}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{formatDurationHours(row.avgFirstResponseHours)}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">{formatDurationHours(row.avgFulfillHours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ReportTableCard>

        <ReportTableCard title="Fulfillment status mix" subtitle="Distribution across current order scope">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-4 py-2.5">Status</th>
                <th className="text-right px-3 py-2.5">Orders</th>
                <th className="text-right px-4 py-2.5">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byFulfillmentStatus.map((row) => (
                <tr key={row.status} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{row.status}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.count}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">{row.pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ReportTableCard>
      </div>

      {/* Agent Scorecard */}
      <ReportTableCard
        title="CS agent & operations handling scorecard"
        subtitle="Full fastest/slowest fulfillment and response benchmarks per staff member"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">Agent / Team</th>
                <th className="text-right px-3 py-2.5">Orders touched</th>
                <th className="text-right px-3 py-2.5">Fulfilled</th>
                <th className="text-right px-3 py-2.5">Avg response</th>
                <th className="text-right px-3 py-2.5">Avg fulfill</th>
                <th className="text-right px-3 py-2.5">Fastest</th>
                <th className="text-right px-5 py-2.5">Slowest</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byAgent.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-slate-400">
                    No agent handling timestamps recorded in this scope.
                  </td>
                </tr>
              ) : (
                data.byAgent.map((row) => (
                  <tr key={row.agent} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 font-medium text-slate-900">{row.agent}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.ordersHandled}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 font-semibold">{row.fulfilledCount}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{formatDurationHours(row.avgFirstResponseHours)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0B3B8C]">{formatDurationHours(row.avgFulfillHours)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatDurationHours(row.fastestFulfillHours)}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-amber-700">{formatDurationHours(row.slowestFulfillHours)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ReportTableCard>

      {/* Full Unfulfilled Waiting Queue */}
      <ReportTableCard
        title="Full unfulfilled & partial order queue"
        subtitle={`${filteredQueue.length} order(s) waiting for dispatch`}
        action={
          <>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyOverdue}
                onChange={(e) => {
                  setOnlyOverdue(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-300"
              />
              Overdue only ({overdueCount})
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => {
                  setQueueSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search order or customer..."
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
                <th className="text-left px-5 py-2.5">Order</th>
                <th className="text-left px-3 py-2.5">Customer / City</th>
                <th className="text-left px-3 py-2.5">Placed</th>
                <th className="text-left px-3 py-2.5">Status</th>
                <th className="text-left px-3 py-2.5">Courier</th>
                <th className="text-right px-3 py-2.5">Value</th>
                <th className="text-right px-3 py-2.5">Waiting</th>
                <th className="text-right px-5 py-2.5">SLA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center text-emerald-700">
                    No waiting orders match your filter.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr key={row.orderId} className="hover:bg-slate-50">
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
                      <p className="text-[11px] text-slate-500">{row.itemCount} unit(s)</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-slate-900">{row.customerName}</p>
                      <p className="text-[11px] text-slate-500">{row.city} · {row.region}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{formatShortDate(row.createdAt)}</td>
                    <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{row.fulfillmentStatus}</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{row.courier}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{formatPhp(row.totalPhp)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">{formatDurationHours(row.waitingHours)}</td>
                    <td className={`px-5 py-2.5 text-right font-semibold whitespace-nowrap ${row.isOverdue ? 'text-rose-700' : 'text-amber-700'}`}>
                      {row.isOverdue ? 'Overdue' : `≤ ${formatDurationHours(row.targetHours)}`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={page}
          totalItems={filteredQueue.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </ReportTableCard>
    </div>
  );
}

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
import { buildDeliverySlaReport } from '../../utils/analyticsReports';
import { formatDurationHours } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard, ReportTableCard, TablePagination } from './ReportUi';

interface DeliverySlaReportProps {
  data: ReturnType<typeof buildDeliverySlaReport>;
  onInspectOrder?: (orderId: string) => void;
}

const PAGE_SIZE = 15;

export function DeliverySlaReport({ data, onInspectOrder }: DeliverySlaReportProps) {
  const [stateFilter, setStateFilter] = useState<'All' | 'Overdue' | 'At Risk' | 'Exception'>('All');
  const [page, setPage] = useState(1);

  const filteredShipments = useMemo(() => {
    if (stateFilter === 'All') return data.atRiskOrExceptionShipments;
    return data.atRiskOrExceptionShipments.filter((s) => s.slaState === stateFilter);
  }, [data.atRiskOrExceptionShipments, stateFilter]);

  const pageRows = filteredShipments.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Total active shipments',
            value: data.totalShipments.toLocaleString('en-US'),
            subtext: `${data.totalDelivered.toLocaleString('en-US')} delivered`,
          },
          {
            label: 'On-time delivery rate',
            value: `${data.overallOnTimePct}%`,
            subtext: 'Measured against PH regional targets',
            tone: data.overallOnTimePct >= 85 ? 'success' : 'warning',
          },
          {
            label: 'Overdue SLA',
            value: data.overdueCount,
            subtext: `${data.atRiskCount} additional at risk`,
            tone: data.overdueCount > 0 ? 'danger' : 'success',
          },
          {
            label: 'Open exceptions',
            value: data.openExceptionsCount,
            subtext: 'Failed delivery, address, or delay',
            tone: data.openExceptionsCount > 0 ? 'warning' : 'success',
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ReportCard title="On-time rate by PH region" subtitle="Percentage delivered within target transit days">
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.regionalSla} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="region" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} formatter={(v) => [`${v}%`, 'On-time']} />
                <Bar dataKey="onTimePct" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ReportCard>

        <ReportCard title="Delivery exceptions by reason" subtitle="Open unresolved courier exceptions">
          {data.exceptionsByCode.length === 0 ? (
            <EmptyChartState message="No open delivery exceptions in the selected scope." />
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.exceptionsByCode} layout="vertical" margin={{ top: 4, right: 20, left: 20, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="code" width={128} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="count" name="Exceptions" fill="#E11D48" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>
      </div>

      {/* Regional SLA Table */}
      <ReportTableCard title="Regional SLA benchmark" subtitle="Actual transit speed compared against target window">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">Region</th>
                <th className="text-right px-3 py-2.5">Total shipments</th>
                <th className="text-right px-3 py-2.5">Delivered</th>
                <th className="text-right px-3 py-2.5">Avg transit days</th>
                <th className="text-right px-3 py-2.5">Target</th>
                <th className="text-right px-5 py-2.5">On-time %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.regionalSla.map((row) => (
                <tr key={row.region} className="hover:bg-slate-50">
                  <td className="px-5 py-2.5 font-medium text-slate-900">{row.region}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.shipments}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{row.deliveredCount}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">{row.avgDays}d</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">≤ {row.targetDays}d</td>
                  <td className={`px-5 py-2.5 text-right font-mono font-semibold tabular-nums ${row.onTimePct >= 90 ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {row.onTimePct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ReportTableCard>

      {/* Courier Scorecard */}
      <ReportTableCard title="Courier partner scorecard" subtitle="Shipment volume, turnaround speed, and exception rate by carrier">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">Courier</th>
                <th className="text-right px-3 py-2.5">Total</th>
                <th className="text-right px-3 py-2.5">Pending</th>
                <th className="text-right px-3 py-2.5">In transit</th>
                <th className="text-right px-3 py-2.5">Delivered</th>
                <th className="text-right px-3 py-2.5">Avg days</th>
                <th className="text-right px-3 py-2.5">On-time %</th>
                <th className="text-right px-5 py-2.5">Exceptions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byCourier.map((c) => (
                <tr key={c.courier} className="hover:bg-slate-50">
                  <td className="px-5 py-2.5 font-medium text-slate-900">{c.courier}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 font-semibold">{c.total}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">{c.pending}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#0B3B8C]">{c.inTransit}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{c.delivered}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{c.avgDays !== null ? `${c.avgDays}d` : '—'}</td>
                  <td className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${c.onTimePct === null ? 'text-slate-400' : c.onTimePct >= 85 ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {c.onTimePct !== null ? `${c.onTimePct}%` : '—'}
                  </td>
                  <td className={`px-5 py-2.5 text-right font-mono tabular-nums ${c.exceptions > 0 ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>
                    {c.exceptions} ({c.exceptionRatePct}%)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ReportTableCard>

      {/* Overdue / At-risk / Exception Shipments */}
      <ReportTableCard
        title="At-risk, overdue & exception shipments"
        subtitle={`${filteredShipments.length} shipment(s) needing CS attention`}
        action={
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['All', 'Overdue', 'At Risk', 'Exception'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStateFilter(st);
                  setPage(1);
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md ${
                  stateFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">Order</th>
                <th className="text-left px-3 py-2.5">Customer / Region</th>
                <th className="text-left px-3 py-2.5">Courier / Tracking</th>
                <th className="text-left px-3 py-2.5">Order status</th>
                <th className="text-right px-3 py-2.5">Elapsed / Target</th>
                <th className="text-left px-5 py-2.5">SLA / Exception</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-emerald-700">
                    All shipments are on track.
                  </td>
                </tr>
              ) : (
                pageRows.map((s) => (
                  <tr key={s.orderId} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5">
                      {onInspectOrder ? (
                        <button
                          type="button"
                          onClick={() => onInspectOrder(s.orderId)}
                          className="font-mono font-semibold text-[#0B3B8C] hover:underline"
                        >
                          {s.orderId}
                        </button>
                      ) : (
                        <span className="font-mono font-semibold text-slate-900">{s.orderId}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-slate-900">{s.customerName}</p>
                      <p className="text-[11px] text-slate-500">{s.city} · {s.region}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="text-slate-800">{s.courier}</p>
                      <p className="text-[11px] font-mono text-slate-500">{s.trackingNumber}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{s.status}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {formatDurationHours(s.elapsedHours)} / {formatDurationHours(s.targetHours)}
                    </td>
                    <td className="px-5 py-2.5">
                      <span
                        className={`font-semibold ${
                          s.slaState === 'Exception' || s.slaState === 'Overdue'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {s.exceptionCode || s.slaState}
                      </span>
                      {s.exceptionNote && (
                        <p className="text-[11px] text-slate-500 truncate max-w-[220px]">{s.exceptionNote}</p>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={page}
          totalItems={filteredShipments.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </ReportTableCard>
    </div>
  );
}

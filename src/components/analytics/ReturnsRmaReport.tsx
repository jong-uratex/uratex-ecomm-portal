import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildReturnsRmaReport } from '../../utils/analyticsReports';
import { formatPhp } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard, ReportTableCard } from './ReportUi';

interface ReturnsRmaReportProps {
  data: ReturnType<typeof buildReturnsRmaReport>;
}

export function ReturnsRmaReport({ data }: ReturnsRmaReportProps) {
  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Total RMA claims',
            value: data.totalClaims,
            subtext: `${data.openClaims} open · ${data.completedClaims} completed · ${data.deniedClaims} denied`,
          },
          {
            label: 'Return / claim rate',
            value: `${data.returnRatePct}%`,
            subtext: 'Claims relative to total orders',
            tone: data.returnRatePct > 5 ? 'warning' : 'success',
          },
          {
            label: 'Approval rate',
            value: `${data.approvalRatePct}%`,
            subtext: `${data.replacementsCreated} ₱0 replacement orders created`,
            tone: 'brand',
          },
          {
            label: 'Total refunded',
            value: formatPhp(data.totalRefundedPhp),
            subtext: `${data.refundEventsCount} logged refund event(s)`,
            tone: data.totalRefundedPhp > 0 ? 'warning' : 'default',
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ReportCard title="RMA workflow funnel" subtitle="Distribution across claim lifecycle stages">
          {data.totalClaims === 0 ? (
            <EmptyChartState message="No RMA claims in the selected scope." />
          ) : (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byStatus} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="status" tick={{ fontSize: 10, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="count" name="Claims" fill="#0B3B8C" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>

        <ReportCard title="Claims by type" subtitle="Warranty vs returns, size exchanges, and transit defects">
          {data.byType.length === 0 ? (
            <EmptyChartState message="No RMA claims in the selected scope." />
          ) : (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byType} layout="vertical" margin={{ top: 4, right: 20, left: 20, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="type" width={132} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="count" name="Claims" fill="#0284C7" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ReportTableCard title="Top returned / claimed SKUs" subtitle="Products generating warranty or defect claims">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-5 py-2.5">Product / SKU</th>
                  <th className="text-right px-3 py-2.5">Total claims</th>
                  <th className="text-right px-3 py-2.5">Warranty</th>
                  <th className="text-right px-5 py-2.5">Transit defect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.topReturnedSkus.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-slate-400">No returned SKUs recorded.</td>
                  </tr>
                ) : (
                  data.topReturnedSkus.map((s) => (
                    <tr key={s.sku} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5">
                        <p className="font-medium text-slate-900">{s.productName}</p>
                        <p className="text-[11px] font-mono text-slate-500">{s.sku}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">{s.count}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{s.warrantyCount}</td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-rose-700">{s.defectCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </ReportTableCard>

        <ReportTableCard title="Refund reasons & financial impact" subtitle="Aggregated from order refund history">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <tr>
                  <th className="text-left px-5 py-2.5">Reason</th>
                  <th className="text-right px-3 py-2.5">Events</th>
                  <th className="text-right px-5 py-2.5">Total refunded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.refundReasons.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center text-slate-400">No refund events recorded in this scope.</td>
                  </tr>
                ) : (
                  data.refundReasons.map((r) => (
                    <tr key={r.reason} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5 font-medium text-slate-900">{r.reason}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{r.count}</td>
                      <td className="px-5 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-700">{formatPhp(r.amountPhp)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </ReportTableCard>
      </div>

      <ReportTableCard title="RMA ownership by CS agent" subtitle="Open and completed warranty/return cases per assignee">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">Agent</th>
                <th className="text-right px-3 py-2.5">Total claims</th>
                <th className="text-right px-3 py-2.5">Open</th>
                <th className="text-right px-5 py-2.5">Closed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byAgent.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-slate-400">No RMA agent activity recorded.</td>
                </tr>
              ) : (
                data.byAgent.map((a) => (
                  <tr key={a.agent} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 font-medium text-slate-900">{a.agent}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{a.total}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">{a.open}</td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-emerald-700">{a.completed}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ReportTableCard>
    </div>
  );
}

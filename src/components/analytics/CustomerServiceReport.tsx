import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildCustomerServiceReport } from '../../utils/analyticsReports';
import { formatDurationHours } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard, ReportTableCard } from './ReportUi';

interface CustomerServiceReportProps {
  data: ReturnType<typeof buildCustomerServiceReport>;
}

export function CustomerServiceReport({ data }: CustomerServiceReportProps) {
  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Total inquiries',
            value: data.total,
            subtext: `${data.openCount} open · ${data.resolvedCount} resolved`,
          },
          {
            label: 'SLA compliance',
            value: `${data.compliancePct}%`,
            subtext: `${data.breachedCount} breached · ${data.atRiskCount} at risk`,
            tone: data.breachedCount > 0 ? 'warning' : 'success',
          },
          {
            label: 'Avg first reply',
            value: formatDurationHours(data.avgFirstReplyHours),
            subtext: 'Customer message to first agent reply',
            tone: 'brand',
          },
          {
            label: 'Avg resolution time',
            value: formatDurationHours(data.avgResolutionHours),
            subtext: 'Target SLA: under 8.0h',
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ReportCard title="Inquiry volume by channel" subtitle="Distribution across PH support channels">
          {data.byChannel.length === 0 ? (
            <EmptyChartState />
          ) : (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byChannel} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="channel" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="resolved" name="Resolved" stackId="s" fill="#0B3B8C" maxBarSize={44} />
                  <Bar dataKey="open" name="Open" stackId="s" fill="#93C5FD" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>

        <ReportCard title="Inquiry volume by category" subtitle="Primary reasons customers contact support">
          {data.byCategory.length === 0 ? (
            <EmptyChartState />
          ) : (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byCategory} layout="vertical" margin={{ top: 4, right: 18, left: 20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="category" width={132} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="total" name="Tickets" fill="#0284C7" radius={[0, 4, 4, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ReportCard title="Open backlog aging" subtitle="How long current unresolved tickets have waited">
          <div className="space-y-2.5">
            {data.backlogAging.map((b) => (
              <div key={b.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{b.label}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {b.count} ({b.pct}%)
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      b.label === 'Over 7d' || b.label === '3d – 7d' ? 'bg-rose-600' : 'bg-[#0B3B8C]'
                    }`}
                    style={{ width: `${Math.max(b.count > 0 ? 4 : 0, b.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </ReportCard>

        <ReportTableCard title="Resolution speed by channel" subtitle="Open load and close duration">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-4 py-2.5">Channel</th>
                <th className="text-right px-3 py-2.5">Open</th>
                <th className="text-right px-3 py-2.5">Resolved</th>
                <th className="text-right px-4 py-2.5">Avg close</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byChannel.map((c) => (
                <tr key={c.channel} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{c.channel}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">{c.open}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{c.resolved}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">{formatDurationHours(c.avgResolutionHours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ReportTableCard>

        <ReportTableCard title="Priority & SLA health" subtitle="Ticket urgency and status counts">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-4 py-2.5">Priority</th>
                <th className="text-right px-4 py-2.5">Tickets</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byPriority.map((p) => (
                <tr key={p.priority}>
                  <td className="px-4 py-2 font-medium text-slate-800">{p.priority}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-900">{p.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/60 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
            {data.bySlaState.map((s) => (
              <span key={s.state} className="tabular-nums">
                <strong className="text-slate-800">{s.state}:</strong> {s.count}
              </span>
            ))}
          </div>
        </ReportTableCard>
      </div>

      {/* Full CS Agent Performance Table */}
      <ReportTableCard title="Customer service agent scorecard" subtitle="Full workload, SLA breaches, first-reply speed, and close rates">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left px-5 py-2.5">Agent</th>
                <th className="text-right px-3 py-2.5">Assigned</th>
                <th className="text-right px-3 py-2.5">Open</th>
                <th className="text-right px-3 py-2.5">Resolved</th>
                <th className="text-right px-3 py-2.5">Breached</th>
                <th className="text-right px-3 py-2.5">Avg first reply</th>
                <th className="text-right px-3 py-2.5">Avg close</th>
                <th className="text-right px-5 py-2.5">Close rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.byAgent.map((a) => (
                <tr key={a.agent} className="hover:bg-slate-50">
                  <td className="px-5 py-2.5 font-medium text-slate-900">{a.agent}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{a.total}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700">{a.open}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{a.resolved}</td>
                  <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${a.breached > 0 ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>
                    {a.breached}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{formatDurationHours(a.avgFirstReplyHours)}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">{formatDurationHours(a.avgResolutionHours)}</td>
                  <td className="px-5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0B3B8C]">{a.closeRatePct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ReportTableCard>
    </div>
  );
}

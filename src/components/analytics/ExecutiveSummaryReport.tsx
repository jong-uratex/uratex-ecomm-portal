import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { AnalyticsReportId, buildCustomerInsightsReport, buildCustomerServiceReport, buildDeliverySlaReport, buildFulfillmentSpeedReport, buildInventoryForecastReport, buildReturnsRmaReport, buildSalesRevenueReport } from '../../utils/analyticsReports';
import { formatDurationHours, formatPhp } from '../../utils/portalLogic';
import { EmptyChartState, KpiStrip, ReportCard } from './ReportUi';

interface ExecutiveSummaryReportProps {
  sales: ReturnType<typeof buildSalesRevenueReport>;
  fulfillment: ReturnType<typeof buildFulfillmentSpeedReport>;
  delivery: ReturnType<typeof buildDeliverySlaReport>;
  support: ReturnType<typeof buildCustomerServiceReport>;
  inventory: ReturnType<typeof buildInventoryForecastReport>;
  returns: ReturnType<typeof buildReturnsRmaReport>;
  customers: ReturnType<typeof buildCustomerInsightsReport>;
  onSelectReport: (id: AnalyticsReportId) => void;
}

export function ExecutiveSummaryReport({
  sales,
  fulfillment,
  delivery,
  support,
  inventory,
  returns,
  customers,
  onSelectReport,
}: ExecutiveSummaryReportProps) {
  const reportCards: Array<{
    id: AnalyticsReportId;
    title: string;
    stat: string;
    detail: string;
    accent: string;
  }> = [
    {
      id: 'sales',
      title: 'Sales & Revenue',
      stat: formatPhp(sales.netRevenuePhp),
      detail: `${sales.validOrdersCount.toLocaleString('en-US')} orders · AOV ${formatPhp(sales.avgOrderValuePhp)}`,
      accent: 'text-[#0B3B8C]',
    },
    {
      id: 'fulfillment',
      title: 'Fulfillment Speed',
      stat: formatDurationHours(fulfillment.avgFulfillHours),
      detail: `First reply ${formatDurationHours(fulfillment.avgFirstResponseHours)} · ${fulfillment.within24hPct}% ≤ 24h`,
      accent: 'text-[#0B3B8C]',
    },
    {
      id: 'delivery',
      title: 'Courier & Delivery SLA',
      stat: `${delivery.overallOnTimePct}% on-time`,
      detail: `${delivery.overdueCount} overdue · ${delivery.openExceptionsCount} open exceptions`,
      accent: delivery.overallOnTimePct >= 85 ? 'text-emerald-700' : 'text-amber-700',
    },
    {
      id: 'support',
      title: 'Customer Service',
      stat: `${support.compliancePct}% SLA`,
      detail: `${support.openCount} open · ${support.breachedCount} breached`,
      accent: support.breachedCount > 0 ? 'text-rose-700' : 'text-emerald-700',
    },
    {
      id: 'inventory',
      title: 'Inventory & Reorder',
      stat: `${inventory.totalUnitsOnHand.toLocaleString('en-US')} units`,
      detail: `${inventory.immediateCount} immediate reorder · ${formatPhp(inventory.totalStockValuePhp)} value`,
      accent: inventory.immediateCount > 0 ? 'text-amber-700' : 'text-slate-900',
    },
    {
      id: 'returns',
      title: 'Returns, Refunds & RMA',
      stat: `${returns.totalClaims} claims`,
      detail: `${returns.returnRatePct}% rate · ${formatPhp(returns.totalRefundedPhp)} refunded`,
      accent: 'text-slate-900',
    },
    {
      id: 'customers',
      title: 'Customer Insights',
      stat: `${customers.repeatRatePct}% repeat`,
      detail: `${customers.totalBuyers.toLocaleString('en-US')} buyers · Avg LTV ${formatPhp(customers.avgLtvPhp)}`,
      accent: 'text-emerald-700',
    },
  ];

  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            label: 'Net revenue',
            value: formatPhp(sales.netRevenuePhp),
            subtext: `Gross ${formatPhp(sales.grossRevenuePhp)} · ${sales.refundRatePct}% refunded`,
            tone: 'brand',
          },
          {
            label: 'Avg time to fulfill',
            value: formatDurationHours(fulfillment.avgFulfillHours),
            subtext: `${fulfillment.within24hPct}% within 24h`,
          },
          {
            label: 'Courier on-time rate',
            value: `${delivery.overallOnTimePct}%`,
            subtext: `${delivery.totalDelivered} delivered · ${delivery.openExceptionsCount} exceptions`,
            tone: delivery.overallOnTimePct >= 85 ? 'success' : 'warning',
          },
          {
            label: 'CS SLA compliance',
            value: `${support.compliancePct}%`,
            subtext: `${support.openCount} open · avg close ${formatDurationHours(support.avgResolutionHours)}`,
            tone: support.breachedCount > 0 ? 'warning' : 'success',
          },
          {
            label: 'Repeat customer rate',
            value: `${customers.repeatRatePct}%`,
            subtext: `${customers.vipCount} VIP buyers`,
          },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ReportCard
          title="Revenue trend"
          subtitle={`Grouped by ${sales.granularity} · net of refunds`}
          action={
            <button
              type="button"
              onClick={() => onSelectReport('sales')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0B3B8C] hover:underline"
            >
              Open full Sales report
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          {sales.timeSeries.length === 0 ? (
            <EmptyChartState />
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sales.timeSeries} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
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
                    formatter={(val) => [formatPhp(Number(val)), 'Net revenue']}
                  />
                  <Bar dataKey="netRevenuePhp" fill="#0B3B8C" radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ReportCard>

        <ReportCard
          title="Time-to-fulfill distribution"
          subtitle="Turnaround from order placed to dispatch"
          action={
            <button
              type="button"
              onClick={() => onSelectReport('fulfillment')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0B3B8C] hover:underline"
            >
              Open Fulfillment report
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fulfillment.buckets} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
                  formatter={(val) => [`${val} orders`, 'Count']}
                />
                <Bar dataKey="count" fill="#0284C7" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ReportCard>
      </div>

      {/* Report Directory */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Full segmented reports</h2>
          <p className="text-xs text-slate-500">Select any report page below to inspect every chart, scorecard, and full data table</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {reportCards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectReport(card.id)}
              className="group text-left bg-white border border-slate-200 hover:border-[#0B3B8C]/40 rounded-lg p-4 transition-colors flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{card.title}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#0B3B8C] transition-colors shrink-0" />
                </div>
                <p className={`mt-2 text-xl font-bold font-mono tabular-nums ${card.accent}`}>
                  {card.stat}
                </p>
              </div>
              <p className="text-[11px] text-slate-500 tabular-nums">{card.detail}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

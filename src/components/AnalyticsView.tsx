import { useMemo, useState } from 'react';
import { InquiryTicket, InventoryItem, Order, RmaClaim } from '../types/portal';
import {
  ANALYTICS_REPORTS,
  AnalyticsFilters,
  AnalyticsReportId,
  buildCustomerInsightsReport,
  buildCustomerServiceReport,
  buildDeliverySlaReport,
  buildFulfillmentSpeedReport,
  buildInventoryForecastReport,
  buildReturnsRmaReport,
  buildSalesRevenueReport,
  filterAnalyticsDataset,
} from '../utils/analyticsReports';
import {
  buildCsvDocument,
  buildShiftSummaryCsv,
  triggerCsvDownload,
} from '../utils/portalLogic';
import { AnalyticsControlsBar } from './analytics/AnalyticsControlsBar';
import { CustomerInsightsReport } from './analytics/CustomerInsightsReport';
import { CustomerServiceReport } from './analytics/CustomerServiceReport';
import { DeliverySlaReport } from './analytics/DeliverySlaReport';
import { ExecutiveSummaryReport } from './analytics/ExecutiveSummaryReport';
import { FulfillmentSpeedReport } from './analytics/FulfillmentSpeedReport';
import { InventoryForecastReport } from './analytics/InventoryForecastReport';
import { ReturnsRmaReport } from './analytics/ReturnsRmaReport';
import { SalesRevenueReport } from './analytics/SalesRevenueReport';

interface AnalyticsViewProps {
  orders: Order[];
  inquiries: InquiryTicket[];
  inventory: InventoryItem[];
  rmaClaims: RmaClaim[];
  activeReport: AnalyticsReportId;
  onSelectReport: (report: AnalyticsReportId) => void;
  canExport?: boolean;
  onInspectOrder?: (orderId: string) => void;
}

export function AnalyticsView({
  orders,
  inquiries,
  inventory,
  rmaClaims,
  activeReport,
  onSelectReport,
  canExport = true,
  onInspectOrder,
}: AnalyticsViewProps) {
  const [filters, setFilters] = useState<AnalyticsFilters>({
    preset: 'all',
    region: 'All',
  });

  const scoped = useMemo(
    () => filterAnalyticsDataset(orders, inquiries, rmaClaims, filters),
    [orders, inquiries, rmaClaims, filters]
  );

  const sales = useMemo(() => buildSalesRevenueReport(scoped.orders), [scoped.orders]);
  const fulfillment = useMemo(
    () => buildFulfillmentSpeedReport(scoped.orders, scoped.inquiries),
    [scoped.orders, scoped.inquiries]
  );
  const delivery = useMemo(() => buildDeliverySlaReport(scoped.orders), [scoped.orders]);
  const support = useMemo(() => buildCustomerServiceReport(scoped.inquiries), [scoped.inquiries]);
  const inventoryReport = useMemo(
    () => buildInventoryForecastReport(inventory, scoped.orders),
    [inventory, scoped.orders]
  );
  const returns = useMemo(
    () => buildReturnsRmaReport(scoped.rmaClaims, scoped.orders),
    [scoped.rmaClaims, scoped.orders]
  );
  const customers = useMemo(
    () => buildCustomerInsightsReport(scoped.orders, scoped.inquiries, scoped.rmaClaims),
    [scoped.orders, scoped.inquiries, scoped.rmaClaims]
  );

  const activeMeta = ANALYTICS_REPORTS.find((r) => r.id === activeReport) || ANALYTICS_REPORTS[0];
  const dateStamp = new Date().toISOString().slice(0, 10);

  const handleExportCurrentCsv = () => {
    let csv = '';
    let filename = `uratex-${activeReport}-${dateStamp}.csv`;

    if (activeReport === 'sales') {
      csv = buildCsvDocument(
        ['SKU', 'Product', 'Orders', 'Units Sold', 'Avg Unit Price (PHP)', 'Revenue Share (%)', 'Gross Revenue (PHP)'],
        sales.products.map((p) => [p.sku, p.name, p.orderCount, p.unitsSold, p.avgPricePhp.toFixed(2), p.sharePct, p.grossRevenuePhp.toFixed(2)])
      );
      filename = `uratex-sales-report-${dateStamp}.csv`;
    } else if (activeReport === 'fulfillment') {
      csv = buildCsvDocument(
        ['Order ID', 'Customer', 'City', 'Region', 'Courier', 'Fulfillment Status', 'Waiting Hours', 'Target Hours', 'Overdue'],
        fulfillment.fullOpenQueue.map((q) => [q.orderId, q.customerName, q.city, q.region, q.courier, q.fulfillmentStatus, q.waitingHours, q.targetHours, q.isOverdue ? 'Yes' : 'No'])
      );
      filename = `uratex-fulfillment-queue-${dateStamp}.csv`;
    } else if (activeReport === 'delivery') {
      csv = buildCsvDocument(
        ['Courier', 'Total', 'Pending', 'In Transit', 'Delivered', 'Avg Days', 'On-Time %', 'Exceptions', 'Exception Rate %'],
        delivery.byCourier.map((c) => [c.courier, c.total, c.pending, c.inTransit, c.delivered, c.avgDays ?? '', c.onTimePct ?? '', c.exceptions, c.exceptionRatePct])
      );
      filename = `uratex-delivery-sla-${dateStamp}.csv`;
    } else if (activeReport === 'support') {
      csv = buildCsvDocument(
        ['Agent', 'Assigned', 'Open', 'Resolved', 'Breached SLA', 'Avg First Reply (h)', 'Avg Close (h)', 'Close Rate %'],
        support.byAgent.map((a) => [a.agent, a.total, a.open, a.resolved, a.breached, a.avgFirstReplyHours ?? '', a.avgResolutionHours ?? '', a.closeRatePct])
      );
      filename = `uratex-cs-scorecard-${dateStamp}.csv`;
    } else if (activeReport === 'inventory') {
      csv = buildCsvDocument(
        ['SKU', 'Product', 'Hub', 'Available', 'Units/Day', 'Days Left', 'Est. Stockout', 'Reorder Qty', 'Est. Cost (PHP)', 'Priority'],
        inventoryReport.forecast.map((f) => [f.sku, f.name, f.warehouse, f.available, f.dailyVelocity, f.daysRemaining, f.stockoutDateIso.slice(0, 10), f.recommendedReorderQty, f.reorderValuePhp, f.urgency])
      );
      filename = `uratex-inventory-forecast-${dateStamp}.csv`;
    } else if (activeReport === 'returns') {
      csv = buildCsvDocument(
        ['SKU', 'Product', 'Total Claims', 'Warranty Claims', 'Transit Defects'],
        returns.topReturnedSkus.map((s) => [s.sku, s.productName, s.count, s.warrantyCount, s.defectCount])
      );
      filename = `uratex-returns-rma-${dateStamp}.csv`;
    } else if (activeReport === 'customers') {
      csv = buildCsvDocument(
        ['Customer', 'Email', 'City', 'Region', 'Orders', 'Tickets', 'RMAs', 'VIP', 'Repeat Issue', 'Net Spend (PHP)'],
        customers.customers.map((c) => [c.name, c.email, c.city, c.region, c.orders, c.tickets, c.rmas, c.isVip ? 'Yes' : 'No', c.repeatIssue ? 'Yes' : 'No', c.netSpendPhp.toFixed(2)])
      );
      filename = `uratex-customer-insights-${dateStamp}.csv`;
    } else {
      csv = buildCsvDocument(
        ['Period', 'Orders', 'Gross Revenue (PHP)', 'Refunded (PHP)', 'Net Revenue (PHP)', 'Units Sold'],
        sales.timeSeries.map((pt) => [pt.label, pt.orders, pt.grossRevenuePhp.toFixed(2), pt.refundedPhp.toFixed(2), pt.netRevenuePhp.toFixed(2), pt.units])
      );
      filename = `uratex-executive-summary-${dateStamp}.csv`;
    }

    triggerCsvDownload(filename, csv);
  };

  const handleExportShiftSummary = () => {
    const csv = buildShiftSummaryCsv(
      scoped.orders,
      scoped.inquiries,
      inventory,
      scoped.rmaClaims,
      new Date().toISOString()
    );
    triggerCsvDownload(`uratex-cs-shift-summary-${dateStamp}.csv`, csv);
  };

  return (
    <div className="space-y-5">
      {/* Segmented Report Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200 no-print">
        {ANALYTICS_REPORTS.map((report) => {
          const isActive = report.id === activeReport;
          return (
            <button
              key={report.id}
              type="button"
              onClick={() => {
                onSelectReport(report.id);
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors -mb-[5px] ${
                isActive
                  ? 'border-[#0B3B8C] text-[#0B3B8C] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              {report.label}
            </button>
          );
        })}
      </div>

      {/* Print-only header */}
      <div className="hidden print:block mb-4 border-b border-slate-300 pb-3">
        <h1 className="text-xl font-bold text-slate-900">Uratex Ecomm Portal — {activeMeta.label}</h1>
        <p className="text-xs text-slate-600">
          {scoped.bounds.label} · {filters.region === 'All' ? 'All PH regions' : filters.region} · Generated {dateStamp}
        </p>
      </div>

      <AnalyticsControlsBar
        filters={filters}
        availableYears={scoped.bounds.availableYears}
        activePeriodLabel={scoped.bounds.label}
        canExport={canExport}
        exportLabel={`Export ${activeMeta.shortLabel} CSV`}
        onChangeFilters={setFilters}
        onExportCurrentCsv={handleExportCurrentCsv}
        onExportShiftSummary={handleExportShiftSummary}
      />

      {activeReport === 'overview' && (
        <ExecutiveSummaryReport
          sales={sales}
          fulfillment={fulfillment}
          delivery={delivery}
          support={support}
          inventory={inventoryReport}
          returns={returns}
          customers={customers}
          onSelectReport={(id) => {
            onSelectReport(id);
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
        />
      )}

      {activeReport === 'sales' && <SalesRevenueReport data={sales} />}

      {activeReport === 'fulfillment' && (
        <FulfillmentSpeedReport data={fulfillment} onInspectOrder={onInspectOrder} />
      )}

      {activeReport === 'delivery' && (
        <DeliverySlaReport data={delivery} onInspectOrder={onInspectOrder} />
      )}

      {activeReport === 'support' && <CustomerServiceReport data={support} />}

      {activeReport === 'inventory' && <InventoryForecastReport data={inventoryReport} />}

      {activeReport === 'returns' && <ReturnsRmaReport data={returns} />}

      {activeReport === 'customers' && <CustomerInsightsReport data={customers} />}
    </div>
  );
}

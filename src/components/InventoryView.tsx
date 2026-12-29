import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ClipboardCheck,
  Download,
  Package,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { CS_AGENTS, WAREHOUSES } from '../data/seedData';
import {
  AuditLine,
  InventoryAuditSession,
  InventoryItem,
  StockAdjustmentLog,
  StockHealth,
  StockTransfer,
  TransferStatus,
  WarehouseHub,
} from '../types/portal';
import {
  buildCsvDocument,
  computeAuditVariances,
  formatDateTime,
  formatPhp,
  getAvailableStock,
  getStockHealth,
  triggerCsvDownload,
} from '../utils/portalLogic';
import { StockHealthLabel, TransferStatusLabel } from './StatusText';

interface InventoryViewProps {
  inventory: InventoryItem[];
  stockLogs: StockAdjustmentLog[];
  stockTransfers: StockTransfer[];
  auditSessions: InventoryAuditSession[];
  onAdjustStock: (sku: string, delta: number, reason: string) => void;
  onPullShopifyInventory: () => Promise<void>;
  onPushShopifyInventory: (sku: string, onHand: number) => Promise<void>;
  onCreateTransfer: (draft: {
    sku: string;
    quantity: number;
    fromHub: WarehouseHub;
    toHub: WarehouseHub;
    referenceNote: string;
  }) => void;
  onUpdateTransferStatus: (transferId: string, status: TransferStatus) => void;
  onCommitAudit: (draft: {
    warehouse: WarehouseHub;
    auditor: string;
    notes: string;
    lines: AuditLine[];
    totalVarianceUnits: number;
    totalVarianceValuePhp: number;
  }) => void;
}

type InventoryTab = 'levels' | 'transfers' | 'audit';

export function InventoryView({
  inventory,
  stockLogs,
  stockTransfers,
  auditSessions,
  onAdjustStock,
  onPullShopifyInventory,
  onPushShopifyInventory,
  onCreateTransfer,
  onUpdateTransferStatus,
  onCommitAudit,
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<InventoryTab>('levels');
  const [query, setQuery] = useState('');
  const [healthFilter, setHealthFilter] = useState<StockHealth | 'All'>('All');
  const [warehouseFilter, setWarehouseFilter] = useState('All');
  const [adjustingItem, setAdjustingItem] = useState<InventoryItem | null>(null);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [pushingSku, setPushingSku] = useState<string | null>(null);

  // Cycle count audit state
  const [auditWarehouse, setAuditWarehouse] = useState<WarehouseHub>('Valenzuela Main Hub');
  const [auditor, setAuditor] = useState<string>(CS_AGENTS[0]);
  const [auditNotes, setAuditNotes] = useState('');
  const [countedMap, setCountedMap] = useState<Record<string, number>>({});
  const [reasonMap, setReasonMap] = useState<Record<string, AuditLine['reasonCode']>>({});

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inventory.filter((item) => {
      const health = getStockHealth(item);
      if (healthFilter !== 'All' && health !== healthFilter) return false;
      if (warehouseFilter !== 'All' && item.warehouse !== warehouseFilter) return false;
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.sizeVariant.toLowerCase().includes(q)
      );
    });
  }, [inventory, query, healthFilter, warehouseFilter]);

  const auditScopeItems = useMemo(
    () => inventory.filter((i) => i.warehouse === auditWarehouse),
    [inventory, auditWarehouse]
  );

  const auditSummary = useMemo(
    () => computeAuditVariances(auditScopeItems, countedMap, reasonMap),
    [auditScopeItems, countedMap, reasonMap]
  );

  const totalOnHand = inventory.reduce((sum, i) => sum + i.onHand, 0);
  const totalReserved = inventory.reduce((sum, i) => sum + i.reserved, 0);
  const totalValuePhp = inventory.reduce((sum, i) => sum + i.onHand * i.unitPricePhp, 0);

  const handleExport = () => {
    const csv = buildCsvDocument(
      ['SKU', 'Product', 'Category', 'Variant', 'Warehouse', 'On Hand', 'Reserved', 'Available', 'Reorder Point', 'Status', 'Unit Price (PHP)'],
      filtered.map((i) => [
        i.sku,
        i.name,
        i.category,
        i.sizeVariant,
        i.warehouse,
        i.onHand,
        i.reserved,
        getAvailableStock(i),
        i.reorderPoint,
        getStockHealth(i),
        i.unitPricePhp,
      ])
    );
    triggerCsvDownload(`uratex-inventory-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleExportAudit = () => {
    const csv = buildCsvDocument(
      ['SKU', 'Product', 'Warehouse', 'System Qty', 'Physical Count', 'Variance Units', 'Variance Value (PHP)', 'Reason Code'],
      auditSummary.lines.map((l) => [
        l.sku,
        l.productName,
        auditWarehouse,
        l.systemQty,
        l.countedQty,
        l.varianceUnits,
        l.varianceValuePhp,
        l.reasonCode,
      ])
    );
    triggerCsvDownload(`uratex-cycle-audit-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handlePull = async () => {
    setPulling(true);
    try {
      await onPullShopifyInventory();
    } finally {
      setPulling(false);
    }
  };

  const handlePush = async (item: InventoryItem) => {
    setPushingSku(item.sku);
    try {
      await onPushShopifyInventory(item.sku, item.onHand);
    } finally {
      setPushingSku(null);
    }
  };

  const handleCommitAuditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (auditSummary.lines.length === 0) return;
    onCommitAudit({
      warehouse: auditWarehouse,
      auditor,
      notes: auditNotes.trim() || `Physical cycle count for ${auditWarehouse}.`,
      lines: auditSummary.lines,
      totalVarianceUnits: auditSummary.totalVarianceUnits,
      totalVarianceValuePhp: auditSummary.totalVarianceValuePhp,
    });
    setCountedMap({});
    setReasonMap({});
    setAuditNotes('');
  };

  return (
    <div className="space-y-5">
      {/* Stock Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-lg">
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Total units on hand</p>
          <p className="mt-1 text-xl font-bold font-mono text-slate-900 tabular-nums">{totalOnHand}</p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Reserved for open orders</p>
          <p className="mt-1 text-xl font-bold font-mono text-slate-900 tabular-nums">{totalReserved}</p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Estimated retail value</p>
          <p className="mt-1 text-xl font-bold font-mono text-slate-900 tabular-nums">
            {formatPhp(totalValuePhp)}
          </p>
        </div>
      </div>

      {/* Primary Section Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setActiveTab('levels')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'levels' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            Stock levels
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('transfers')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'transfers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Hub transfers <span className="text-slate-400 tabular-nums">{stockTransfers.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Cycle count audit
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'levels' && (
            <button
              type="button"
              onClick={handlePull}
              disabled={pulling}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B3B8C] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pulling ? 'animate-spin' : ''}`} />
              {pulling ? 'Pulling...' : 'Pull Shopify stock'}
            </button>
          )}
          {activeTab === 'transfers' && (
            <button
              type="button"
              onClick={() => setShowTransferModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New hub transfer
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: STOCK LEVELS */}
      {activeTab === 'levels' && (
        <div className="space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['All', 'In Stock', 'Low Stock', 'Out of Stock'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setHealthFilter(status)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    healthFilter === status ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="inv-warehouse-filter" className="sr-only">
                Filter by warehouse hub
              </label>
              <select
                id="inv-warehouse-filter"
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="All">All warehouses</option>
                {WAREHOUSES.map((w) => (
                  <option key={w} value={w}>{w}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="inv-search-input" className="sr-only">
              Search Uratex inventory by SKU or product name
            </label>
            <input
              id="inv-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SKU, product line, or size..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="text-left px-5 py-3">Product</th>
                    <th className="text-left px-3 py-3">Warehouse</th>
                    <th className="text-right px-3 py-3">On hand</th>
                    <th className="text-right px-3 py-3">Available</th>
                    <th className="text-right px-3 py-3">Reorder pt.</th>
                    <th className="text-left px-3 py-3">Health</th>
                    <th className="text-right px-5 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                        No inventory SKUs match your current filter.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((item) => {
                      const health = getStockHealth(item);
                      const available = getAvailableStock(item);
                      return (
                        <tr key={item.sku} className="hover:bg-slate-50 transition-colors">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                                {item.imageUrl ? (
                                  <img
                                    src={item.imageUrl}
                                    alt={item.name}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Package className="w-4 h-4 text-slate-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 truncate">{item.name}</p>
                                <p className="text-xs text-slate-500">
                                  <span className="font-mono">{item.sku}</span> · {item.sizeVariant}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {item.warehouse}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                            {item.onHand}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                            {available}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                            {item.reorderPoint}
                          </td>
                          <td className="px-3 py-3">
                            <StockHealthLabel health={health} />
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => setAdjustingItem(item)}
                                className="text-xs font-medium text-[#0B3B8C] hover:underline"
                              >
                                Adjust
                              </button>
                              <button
                                type="button"
                                disabled={pushingSku === item.sku}
                                onClick={() => handlePush(item)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
                              >
                                <Upload className="w-3 h-3" />
                                {pushingSku === item.sku ? 'Pushing...' : 'Push'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Adjustments Log */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Recent stock adjustments</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left px-5 py-2.5">SKU</th>
                    <th className="text-left px-3 py-2.5">Product</th>
                    <th className="text-right px-3 py-2.5">Change</th>
                    <th className="text-right px-3 py-2.5">New qty</th>
                    <th className="text-left px-3 py-2.5">Reason</th>
                    <th className="text-left px-5 py-2.5">Logged by</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockLogs.slice(0, 10).map((log) => (
                    <tr key={log.id}>
                      <td className="px-5 py-2.5 font-mono text-slate-700">{log.sku}</td>
                      <td className="px-3 py-2.5 text-slate-900">{log.productName}</td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          log.delta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {log.delta >= 0 ? `+${log.delta}` : log.delta}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                        {log.newQty}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{log.reason}</td>
                      <td className="px-5 py-2.5 text-slate-500 whitespace-nowrap">
                        {log.actor} · {formatDateTime(log.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: MULTI-HUB STOCK TRANSFERS */}
      {activeTab === 'transfers' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="text-left px-5 py-3">Transfer ID</th>
                  <th className="text-left px-3 py-3">SKU & Product</th>
                  <th className="text-right px-3 py-3">Qty</th>
                  <th className="text-left px-3 py-3">Route</th>
                  <th className="text-left px-3 py-3">Status</th>
                  <th className="text-left px-3 py-3">Notes</th>
                  <th className="text-right px-5 py-3">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stockTransfers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                      No hub transfers logged yet.
                    </td>
                  </tr>
                ) : (
                  stockTransfers.map((trf) => (
                    <tr key={trf.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-slate-900">{trf.id}</p>
                        <p className="text-[11px] text-slate-500">{formatDateTime(trf.createdAt)}</p>
                      </td>
                      <td className="px-3 py-3 max-w-[230px]">
                        <p className="text-xs font-medium text-slate-900 truncate">{trf.productName}</p>
                        <p className="text-xs font-mono text-slate-500">{trf.sku}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {trf.quantity}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">
                        {trf.fromHub} → <span className="font-medium text-slate-900">{trf.toHub}</span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <TransferStatusLabel status={trf.status} />
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600 max-w-[220px] truncate">
                        {trf.referenceNote}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {trf.status === 'Requested' && (
                          <button
                            type="button"
                            onClick={() => onUpdateTransferStatus(trf.id, 'In Transit')}
                            className="text-xs font-medium text-[#0B3B8C] hover:underline"
                          >
                            Mark In Transit
                          </button>
                        )}
                        {trf.status === 'In Transit' && (
                          <button
                            type="button"
                            onClick={() => onUpdateTransferStatus(trf.id, 'Received')}
                            className="text-xs font-medium text-emerald-700 hover:underline"
                          >
                            Confirm Received
                          </button>
                        )}
                        {(trf.status === 'Received' || trf.status === 'Cancelled') && (
                          <span className="text-xs text-slate-400">
                            {trf.receivedAt ? formatDateTime(trf.receivedAt) : 'Closed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: INVENTORY CYCLE COUNT AUDIT */}
      {activeTab === 'audit' && (
        <div className="space-y-5">
          <form onSubmit={handleCommitAuditSubmit} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">Physical cycle count worksheet</h2>
                <p className="text-xs text-slate-500">
                  Compare system on-hand stock vs physical rack count. Variances update inventory and log to the audit trail upon commit.
                </p>
              </div>
              <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
                <label htmlFor="audit-warehouse" className="sr-only">
                  Warehouse hub to audit
                </label>
                <select
                  id="audit-warehouse"
                  value={auditWarehouse}
                  onChange={(e) => {
                    setAuditWarehouse(e.target.value as WarehouseHub);
                    setCountedMap({});
                    setReasonMap({});
                  }}
                  className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg whitespace-nowrap"
                >
                  {WAREHOUSES.map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
                <label htmlFor="audit-auditor" className="sr-only">
                  Auditor name
                </label>
                <select
                  id="audit-auditor"
                  value={auditor}
                  onChange={(e) => setAuditor(e.target.value)}
                  className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg whitespace-nowrap"
                >
                  {CS_AGENTS.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleExportAudit}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export worksheet
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="text-left px-5 py-3">SKU / Product</th>
                    <th className="text-right px-3 py-3">System Qty</th>
                    <th className="text-right px-3 py-3">Physical Count</th>
                    <th className="text-right px-3 py-3">Variance (Units)</th>
                    <th className="text-right px-3 py-3">Variance (PHP)</th>
                    <th className="text-left px-5 py-3">Reason Code</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditSummary.lines.map((line) => (
                    <tr key={line.sku}>
                      <td className="px-5 py-3">
                        <p className="text-xs font-medium text-slate-900">{line.productName}</p>
                        <p className="text-[11px] font-mono text-slate-500">{line.sku}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                        {line.systemQty}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Physical count for ${line.sku}`}
                          value={countedMap[line.sku] ?? line.systemQty}
                          onChange={(e) =>
                            setCountedMap((prev) => ({
                              ...prev,
                              [line.sku]: Math.max(0, Number(e.target.value)),
                            }))
                          }
                          className="w-20 px-2 py-1 text-right font-mono text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20"
                        />
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums ${
                          line.varianceUnits === 0
                            ? 'text-slate-400'
                            : line.varianceUnits > 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {line.varianceUnits > 0 ? `+${line.varianceUnits}` : line.varianceUnits}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono text-xs tabular-nums ${
                          line.varianceValuePhp === 0
                            ? 'text-slate-400'
                            : line.varianceValuePhp > 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {line.varianceValuePhp > 0 ? `+${formatPhp(line.varianceValuePhp)}` : formatPhp(line.varianceValuePhp)}
                      </td>
                      <td className="px-5 py-3">
                        <select
                          aria-label={`Variance reason for ${line.sku}`}
                          value={reasonMap[line.sku] || line.reasonCode}
                          disabled={line.varianceUnits === 0}
                          onChange={(e) =>
                            setReasonMap((prev) => ({
                              ...prev,
                              [line.sku]: e.target.value as AuditLine['reasonCode'],
                            }))
                          }
                          className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md disabled:bg-slate-50 disabled:text-slate-400"
                        >
                          <option value="Match">Match</option>
                          <option value="Shrinkage / Loss">Shrinkage / Loss</option>
                          <option value="Unlogged Restock">Unlogged Restock</option>
                          <option value="Damaged / Scrap">Damaged / Scrap</option>
                          <option value="Picking Error">Picking Error</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="text-slate-600">
                  Net variance:{' '}
                  <strong className={`font-mono tabular-nums ${auditSummary.totalVarianceUnits < 0 ? 'text-rose-700' : auditSummary.totalVarianceUnits > 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {auditSummary.totalVarianceUnits > 0 ? `+${auditSummary.totalVarianceUnits}` : auditSummary.totalVarianceUnits} units
                  </strong>
                </span>
                <span className="text-slate-600">
                  Value impact:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {formatPhp(auditSummary.totalVarianceValuePhp)}
                  </strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={auditNotes}
                  onChange={(e) => setAuditNotes(e.target.value)}
                  placeholder="Audit sign-off note (e.g. Rack B2 check)..."
                  aria-label="Audit sign-off note"
                  className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg w-60"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg whitespace-nowrap"
                >
                  Commit audit & adjust ledger
                </button>
              </div>
            </div>
          </form>

          {/* Past Audit Sessions */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Committed audit sessions</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left px-5 py-2.5">Audit ID</th>
                    <th className="text-left px-3 py-2.5">Warehouse</th>
                    <th className="text-left px-3 py-2.5">Auditor</th>
                    <th className="text-right px-3 py-2.5">SKUs Checked</th>
                    <th className="text-right px-3 py-2.5">Net Units</th>
                    <th className="text-right px-3 py-2.5">Value Impact</th>
                    <th className="text-left px-5 py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditSessions.map((session) => (
                    <tr key={session.id}>
                      <td className="px-5 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {session.id}
                        <p className="text-[11px] font-sans font-normal text-slate-500">
                          {formatDateTime(session.createdAt)}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{session.warehouse}</td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{session.auditor}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {session.lines.length}
                      </td>
                      <td className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${session.totalVarianceUnits < 0 ? 'text-rose-700' : session.totalVarianceUnits > 0 ? 'text-emerald-700' : 'text-slate-600'}`}>
                        {session.totalVarianceUnits > 0 ? `+${session.totalVarianceUnits}` : session.totalVarianceUnits}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                        {formatPhp(session.totalVarianceValuePhp)}
                      </td>
                      <td className="px-5 py-2.5 text-slate-600">{session.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {adjustingItem && (
        <AdjustStockModal
          item={adjustingItem}
          onClose={() => setAdjustingItem(null)}
          onSubmit={(delta, reason) => {
            onAdjustStock(adjustingItem.sku, delta, reason);
            setAdjustingItem(null);
          }}
        />
      )}

      {showTransferModal && (
        <CreateTransferModal
          inventory={inventory}
          onClose={() => setShowTransferModal(false)}
          onCreate={(draft) => {
            onCreateTransfer(draft);
            setShowTransferModal(false);
          }}
        />
      )}
    </div>
  );
}

function CreateTransferModal({
  inventory,
  onClose,
  onCreate,
}: {
  inventory: InventoryItem[];
  onClose: () => void;
  onCreate: InventoryViewProps['onCreateTransfer'];
}) {
  const [sku, setSku] = useState(inventory[0]?.sku || 'URX-OCB-Q60');
  const [quantity, setQuantity] = useState(5);
  const [fromHub, setFromHub] = useState<WarehouseHub>('Valenzuela Main Hub');
  const [toHub, setToHub] = useState<WarehouseHub>('Mandaue Cebu Hub');
  const [referenceNote, setReferenceNote] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (fromHub === toHub || quantity <= 0) return;
    onCreate({
      sku,
      quantity: Math.round(quantity),
      fromHub,
      toHub,
      referenceNote: referenceNote.trim() || `Inter-hub replenishment ${fromHub} → ${toHub}`,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Create hub transfer">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Request multi-hub stock transfer</h2>
          <button type="button" onClick={onClose} aria-label="Close transfer modal" className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label htmlFor="trf-sku" className="block text-xs font-medium text-slate-600 mb-1">SKU</label>
            <select id="trf-sku" value={sku} onChange={(e) => setSku(e.target.value)} className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg">
              {inventory.map((i) => (
                <option key={i.sku} value={i.sku}>
                  {i.sku} — {i.name} ({i.onHand} on hand)
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="trf-from" className="block text-xs font-medium text-slate-600 mb-1">Origin hub</label>
              <select id="trf-from" value={fromHub} onChange={(e) => setFromHub(e.target.value as WarehouseHub)} className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg">
                {WAREHOUSES.map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="trf-to" className="block text-xs font-medium text-slate-600 mb-1">Destination hub</label>
              <select id="trf-to" value={toHub} onChange={(e) => setToHub(e.target.value as WarehouseHub)} className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg">
                {WAREHOUSES.map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="trf-qty" className="block text-xs font-medium text-slate-600 mb-1">Transfer quantity</label>
            <input id="trf-qty" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" />
          </div>
          <div>
            <label htmlFor="trf-note" className="block text-xs font-medium text-slate-600 mb-1">Freight / dispatch reference</label>
            <input id="trf-note" type="text" value={referenceNote} onChange={(e) => setReferenceNote(e.target.value)} placeholder="e.g. RoRo manifest #MNL-CEB-45" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
          </div>
          {fromHub === toHub && (
            <p className="text-xs text-rose-700">Origin and destination hubs must be different.</p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg">Cancel</button>
            <button type="submit" disabled={fromHub === toHub} className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg disabled:opacity-50">
              Create transfer
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AdjustStockModal({
  item,
  onClose,
  onSubmit,
}: {
  item: InventoryItem;
  onClose: () => void;
  onSubmit: (delta: number, reason: string) => void;
}) {
  const [delta, setDelta] = useState(15);
  const [reason, setReason] = useState('Warehouse Restock');
  const projected = Math.max(0, item.onHand + (Number.isFinite(delta) ? delta : 0));

  const handleForm = (e: FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(delta) || delta === 0) return;
    onSubmit(delta, reason);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={`Adjust stock for ${item.sku}`}>
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Adjust inventory</h2>
            <p className="text-xs text-slate-500 font-mono">{item.sku} · {item.warehouse}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close stock adjustment modal" className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleForm} className="p-6 space-y-4">
          <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm">
            <span className="text-slate-600">Current on hand</span>
            <span className="font-mono font-bold text-slate-900 tabular-nums">{item.onHand} units</span>
          </div>
          <div>
            <label htmlFor="adj-delta" className="block text-xs font-medium text-slate-600 mb-1">
              Adjustment quantity (use negative to deduct)
            </label>
            <input
              id="adj-delta"
              type="number"
              value={delta}
              onChange={(e) => setDelta(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
            />
            <p className="mt-1 text-xs text-slate-500">
              Projected on hand: <strong className="font-mono text-slate-900 tabular-nums">{projected}</strong> units
            </p>
          </div>
          <div>
            <label htmlFor="adj-reason" className="block text-xs font-medium text-slate-600 mb-1">
              Reason
            </label>
            <select
              id="adj-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
            >
              <option value="Warehouse Restock">Warehouse Restock</option>
              <option value="Production Batch Transfer">Production Batch Transfer</option>
              <option value="Cycle Count Correction">Cycle Count Correction</option>
              <option value="Damaged / Quarantine">Damaged / Quarantine</option>
              <option value="Customer Return Restock">Customer Return Restock</option>
            </select>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg">
              Apply adjustment
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

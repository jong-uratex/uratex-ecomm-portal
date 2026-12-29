import { FormEvent, useMemo, useState } from 'react';
import { Download, Package, Search, X } from 'lucide-react';
import { WAREHOUSES } from '../data/seedData';
import { InventoryItem, StockAdjustmentLog, StockHealth } from '../types/portal';
import {
  buildCsvDocument,
  formatDateTime,
  formatPhp,
  getAvailableStock,
  getStockHealth,
  triggerCsvDownload,
} from '../utils/portalLogic';
import { StockHealthLabel } from './StatusText';

interface InventoryViewProps {
  inventory: InventoryItem[];
  stockLogs: StockAdjustmentLog[];
  onAdjustStock: (sku: string, delta: number, reason: string) => void;
}

export function InventoryView({ inventory, stockLogs, onAdjustStock }: InventoryViewProps) {
  const [query, setQuery] = useState('');
  const [healthFilter, setHealthFilter] = useState<StockHealth | 'All'>('All');
  const [warehouseFilter, setWarehouseFilter] = useState('All');
  const [adjustingItem, setAdjustingItem] = useState<InventoryItem | null>(null);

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

      {/* Filters & Export */}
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
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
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

      {/* Inventory Table */}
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
                <th className="text-right px-5 py-3">Action</th>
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
                        <button
                          type="button"
                          onClick={() => setAdjustingItem(item)}
                          className="text-xs font-medium text-[#0B3B8C] hover:underline"
                        >
                          Adjust stock
                        </button>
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
              {stockLogs.slice(0, 8).map((log) => (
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
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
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

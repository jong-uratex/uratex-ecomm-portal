import { useMemo } from 'react';
import { Printer, X } from 'lucide-react';
import { Order } from '../../types/portal';
import { formatPhp } from '../../utils/portalLogic';

interface DispatchManifestModalProps {
  orders: Order[];
  preparedBy: string;
  onClose: () => void;
}

export function DispatchManifestModal({ orders, preparedBy, onClose }: DispatchManifestModalProps) {
  const grouped = useMemo(() => {
    const map = new Map<string, Order[]>();
    for (const order of orders) {
      const courier = order.courier || 'Unassigned Courier';
      const list = map.get(courier) || [];
      list.push(order);
      map.set(courier, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [orders]);

  const totalUnits = orders.reduce(
    (sum, o) => sum + o.items.reduce((iSum, i) => iSum + i.quantity, 0),
    0
  );
  const codTotal = orders
    .filter((o) => o.paymentStatus === 'pending')
    .reduce((sum, o) => sum + o.totalPhp, 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] overflow-y-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between print:hidden">
          <h2 className="text-sm font-semibold text-slate-900">
            Daily Dispatch Manifest · {orders.length} order{orders.length === 1 ? '' : 's'}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B3B8C] rounded-md hover:bg-[#082D6B]"
            >
              <Printer className="w-3.5 h-3.5" />
              Print manifest
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dispatch manifest"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 text-xs text-slate-800">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <p className="text-lg font-bold text-slate-900">Uratex Ecomm — Daily Dispatch Manifest</p>
              <p className="text-slate-500 mt-0.5">
                Prepared by {preparedBy} · {new Date().toLocaleDateString('en-PH', { dateStyle: 'long' })}
              </p>
            </div>
            <div className="text-right space-y-0.5 tabular-nums">
              <p className="font-semibold text-slate-900">Orders: {orders.length}</p>
              <p className="text-slate-600">Total units: {totalUnits}</p>
              <p className="text-slate-600">COD to collect: {formatPhp(codTotal)}</p>
            </div>
          </div>

          {grouped.map(([courier, courierOrders]) => (
            <section key={courier} className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">{courier}</h3>
                <span className="text-slate-500 tabular-nums">
                  {courierOrders.length} shipment{courierOrders.length === 1 ? '' : 's'}
                </span>
              </div>
              <table className="w-full border-collapse border border-slate-200 text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="border border-slate-200 px-2.5 py-2 text-left">Order</th>
                    <th className="border border-slate-200 px-2.5 py-2 text-left">Recipient &amp; Address</th>
                    <th className="border border-slate-200 px-2.5 py-2 text-left">Items</th>
                    <th className="border border-slate-200 px-2.5 py-2 text-left">Tracking #</th>
                    <th className="border border-slate-200 px-2.5 py-2 text-right">Amount / COD</th>
                    <th className="border border-slate-200 px-2.5 py-2 text-center w-14">Loaded</th>
                  </tr>
                </thead>
                <tbody>
                  {courierOrders.map((order) => (
                    <tr key={order.id}>
                      <td className="border border-slate-200 px-2.5 py-2 font-mono font-semibold whitespace-nowrap">
                        {order.id}
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2">
                        <p className="font-medium text-slate-900">
                          {order.customerName}{' '}
                          <span className="font-mono font-normal text-slate-500">
                            {order.customerPhone}
                          </span>
                        </p>
                        <p className="text-slate-600">
                          {order.shippingAddress}, {order.city} ({order.region})
                        </p>
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2">
                        {order.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2 font-mono whitespace-nowrap">
                        {order.trackingNumber || 'Pending'}
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        <p>{formatPhp(order.totalPhp)}</p>
                        <p className="text-[10px] text-slate-500 uppercase">
                          {order.paymentStatus === 'pending' ? 'Collect COD' : 'Paid'}
                        </p>
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2 text-center">☐</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="pt-6 pb-2 grid grid-cols-2 gap-8 text-[11px] text-slate-500">
                <div className="border-t border-slate-300 pt-1.5">
                  Warehouse Dispatch Lead ({courier})
                </div>
                <div className="border-t border-slate-300 pt-1.5">
                  Driver / Courier Representative Name &amp; Signature
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

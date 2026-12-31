import { Printer, X } from 'lucide-react';
import { Order } from '../../types/portal';
import { formatDateTime, formatPhp } from '../../utils/portalLogic';

interface OrderPrintModalProps {
  order: Order;
  mode: 'picklist' | 'waybill';
  onClose: () => void;
}

export function OrderPrintModal({ order, mode, onClose }: OrderPrintModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between print:hidden">
          <h2 className="text-sm font-semibold text-slate-900">
            {mode === 'picklist' ? 'Printable Pick List' : 'Printable Shipping Waybill'} · {order.id}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B3B8C] rounded-md hover:bg-[#082D6B]"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 text-sm text-slate-800">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <p className="text-lg font-bold text-slate-900">Uratex Ecomm Operations</p>
              <p className="text-xs text-slate-500">
                {mode === 'picklist' ? 'Warehouse Pick List' : 'Courier Waybill & Delivery Slip'}
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-base font-bold text-slate-900">{order.id}</p>
              <p className="text-xs text-slate-500">{formatDateTime(order.createdAt)}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="font-semibold uppercase tracking-wide text-slate-500 mb-1">Recipient</p>
              <p className="font-semibold text-slate-900">{order.customerName}</p>
              <p>{order.shippingAddress}</p>
              <p>
                {order.city} · {order.region}
              </p>
              <p className="font-mono mt-0.5">{order.customerPhone}</p>
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wide text-slate-500 mb-1">Dispatch</p>
              <p>Courier: {order.courier}</p>
              <p className="font-mono">Tracking: {order.trackingNumber || 'Pending'}</p>
              <p>Payment: {order.paymentStatus.toUpperCase()} ({order.paymentMethod})</p>
              <p className="font-semibold mt-0.5">Order Total: {formatPhp(order.totalPhp)}</p>
            </div>
          </div>

          <table className="w-full text-xs border-collapse border border-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="border border-slate-200 px-3 py-2 text-left">SKU</th>
                <th className="border border-slate-200 px-3 py-2 text-left">Item</th>
                <th className="border border-slate-200 px-3 py-2 text-right">Qty</th>
                {mode === 'picklist' && (
                  <th className="border border-slate-200 px-3 py-2 text-center w-16">Picked</th>
                )}
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.sku}>
                  <td className="border border-slate-200 px-3 py-2 font-mono">{item.sku}</td>
                  <td className="border border-slate-200 px-3 py-2">
                    {item.name} ({item.variant})
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-right font-mono">
                    {item.quantity}
                  </td>
                  {mode === 'picklist' && (
                    <td className="border border-slate-200 px-3 py-2 text-center">☐</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          <div className="pt-8 grid grid-cols-2 gap-8 text-xs text-slate-500">
            <div className="border-t border-slate-300 pt-2">Prepared / Packed By &amp; Date</div>
            <div className="border-t border-slate-300 pt-2">
              {mode === 'picklist' ? 'Checked By / Hub Lead' : 'Received By Customer (Signature)'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

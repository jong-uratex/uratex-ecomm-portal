import { FormEvent, useState } from 'react';
import { CreditCard, RotateCcw } from 'lucide-react';
import { Order } from '../../types/portal';
import { calculateOrderBreakdown, formatDateTime, formatPhp } from '../../utils/portalLogic';
import { PaymentStatusLabel } from '../StatusText';

interface OrderPaymentCardProps {
  order: Order;
  canRefund: boolean;
  onRefundOrder: (
    orderId: string,
    payload: { amountPhp: number; reason: string; restock: boolean }
  ) => Promise<void>;
}

export function OrderPaymentCard({ order, canRefund, onRefundOrder }: OrderPaymentCardProps) {
  const breakdown = calculateOrderBreakdown(order);
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundRestock, setRefundRestock] = useState(true);
  const [refunding, setRefunding] = useState(false);

  const handleRefundSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > breakdown.remainingPhp) return;
    setRefunding(true);
    try {
      await onRefundOrder(order.id, {
        amountPhp: amount,
        reason: refundReason.trim() || 'Refund issued via Uratex Ecomm Portal',
        restock: refundRestock,
      });
      setShowRefundForm(false);
      setRefundAmount('');
      setRefundReason('');
    } finally {
      setRefunding(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CreditCard className="w-4 h-4 text-slate-400" />
          <PaymentStatusLabel status={order.paymentStatus} />
          <span className="text-slate-300">·</span>
          <span className="text-xs text-slate-600">{order.paymentMethod}</span>
        </div>
        {canRefund && !breakdown.isFullyRefunded && order.status !== 'Cancelled' && (
          <button
            type="button"
            onClick={() => {
              setRefundAmount(String(breakdown.remainingPhp));
              setShowRefundForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Issue refund
          </button>
        )}
      </div>

      <div className="px-5 py-4 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">
            Subtotal{' '}
            <span className="text-slate-400 ml-2">
              {breakdown.itemCount} item{breakdown.itemCount === 1 ? '' : 's'}
            </span>
          </span>
          <span className="font-mono text-slate-800 tabular-nums">{formatPhp(breakdown.subtotalPhp)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">
            Shipping{' '}
            <span className="text-slate-400 ml-2">{order.shippingMethod || 'Standard Shipping'}</span>
          </span>
          <span className="font-mono text-slate-800 tabular-nums">{formatPhp(breakdown.shippingFeePhp)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">
            Taxes{' '}
            <span className="text-slate-400 ml-2">
              {formatPhp(breakdown.taxPhp)} PHP · VAT 12%
            </span>
          </span>
          <span className="text-slate-500">{order.taxesIncluded ? 'Included' : 'Added'}</span>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-4 text-sm font-semibold text-slate-900">
          <span>Total</span>
          <span className="font-mono tabular-nums">{formatPhp(breakdown.totalPhp)}</span>
        </div>

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-4 text-slate-700">
          <span>Paid</span>
          <span className="font-mono tabular-nums">{formatPhp(breakdown.paidPhp)}</span>
        </div>

        {breakdown.refundedPhp > 0 && (
          <div className="flex items-center justify-between gap-4 text-rose-700">
            <span>Refunded</span>
            <span className="font-mono tabular-nums">-{formatPhp(breakdown.refundedPhp)}</span>
          </div>
        )}

        {order.refunds && order.refunds.length > 0 && (
          <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
            {order.refunds.map((rf) => (
              <p key={rf.id} className="text-[11px] text-slate-500">
                Refunded <span className="font-mono text-rose-700">{formatPhp(rf.amountPhp)}</span> —{' '}
                {rf.reason} · {rf.actor} · {formatDateTime(rf.createdAt)}
                {rf.restock ? ' · Restocked' : ''}
              </p>
            ))}
          </div>
        )}
      </div>

      {showRefundForm && canRefund && (
        <form
          onSubmit={handleRefundSubmit}
          className="px-5 py-4 bg-rose-50/50 border-t border-rose-100 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="rf-amount" className="block text-xs font-medium text-slate-700 mb-1">
                Refund amount (max {formatPhp(breakdown.remainingPhp)})
              </label>
              <input
                id="rf-amount"
                type="number"
                step="0.01"
                min="1"
                max={breakdown.remainingPhp}
                required
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label htmlFor="rf-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Reason
              </label>
              <input
                id="rf-reason"
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="e.g. Damaged item, duplicate order"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={refundRestock}
              onChange={(e) => setRefundRestock(e.target.checked)}
              className="rounded border-slate-300 text-[#0B3B8C]"
            />
            Restock returned items back to inventory
          </label>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRefundForm(false)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={refunding}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800 disabled:opacity-60"
            >
              {refunding ? 'Refunding...' : 'Confirm refund'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

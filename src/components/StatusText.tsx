import { InquiryPriority, InquiryStatus, OrderStatus, StockHealth } from '../types/portal';

// Clean unboxed semantic typography (no pill enclosures or pulsing dots)
export function OrderStatusLabel({ status }: { status: OrderStatus }) {
  const tone: Record<OrderStatus, string> = {
    Pending: 'text-amber-700',
    Processing: 'text-[#0B3B8C]',
    Shipped: 'text-sky-700',
    Delivered: 'text-emerald-700',
    Cancelled: 'text-rose-700',
    Returned: 'text-slate-600',
  };
  return <span className={`text-xs font-semibold whitespace-nowrap ${tone[status]}`}>{status}</span>;
}

export function InquiryStatusLabel({ status }: { status: InquiryStatus }) {
  const tone: Record<InquiryStatus, string> = {
    Open: 'text-[#0B3B8C]',
    'In Progress': 'text-sky-700',
    'Waiting Customer': 'text-amber-700',
    Resolved: 'text-emerald-700',
  };
  return <span className={`text-xs font-semibold whitespace-nowrap ${tone[status]}`}>{status}</span>;
}

export function PriorityLabel({ priority }: { priority: InquiryPriority }) {
  const tone: Record<InquiryPriority, string> = {
    Urgent: 'text-rose-700 font-semibold',
    High: 'text-amber-700 font-semibold',
    Normal: 'text-slate-600 font-medium',
    Low: 'text-slate-500 font-medium',
  };
  return <span className={`text-xs whitespace-nowrap ${tone[priority]}`}>{priority}</span>;
}

export function StockHealthLabel({ health }: { health: StockHealth }) {
  const tone: Record<StockHealth, string> = {
    'In Stock': 'text-emerald-700',
    'Low Stock': 'text-amber-700',
    'Out of Stock': 'text-rose-700',
  };
  return <span className={`text-xs font-semibold whitespace-nowrap ${tone[health]}`}>{health}</span>;
}

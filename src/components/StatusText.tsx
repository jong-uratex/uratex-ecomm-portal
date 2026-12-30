import {
  FulfillmentStatus,
  InquiryPriority,
  InquiryStatus,
  Order,
  OrderStatus,
  RmaStatus,
  SlaState,
  StockHealth,
  TransferStatus,
} from '../types/portal';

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

export function FulfillmentStatusLabel({ status }: { status: FulfillmentStatus }) {
  const tone: Record<FulfillmentStatus, string> = {
    Unfulfilled: 'text-amber-700',
    'Partially fulfilled': 'text-sky-700',
    Fulfilled: 'text-emerald-700',
    Restocked: 'text-slate-600',
    Scheduled: 'text-[#0B3B8C]',
    'On hold': 'text-rose-700',
  };
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${tone[status]}`}>
      {status}
    </span>
  );
}

export function PaymentStatusLabel({ status }: { status: Order['paymentStatus'] }) {
  const map: Record<Order['paymentStatus'], { label: string; tone: string }> = {
    paid: { label: 'Paid', tone: 'text-emerald-700' },
    pending: { label: 'Payment pending', tone: 'text-amber-700' },
    partially_refunded: { label: 'Partially refunded', tone: 'text-sky-700' },
    refunded: { label: 'Refunded', tone: 'text-rose-700' },
  };
  const cfg = map[status] || { label: status, tone: 'text-slate-600' };
  return <span className={`text-xs font-semibold whitespace-nowrap ${cfg.tone}`}>{cfg.label}</span>;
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

export function SlaStateLabel({ state, text }: { state: SlaState; text: string }) {
  const tone: Record<SlaState, string> = {
    'On Track': 'text-emerald-700',
    'At Risk': 'text-amber-700',
    Breached: 'text-rose-700',
    Resolved: 'text-slate-400',
  };
  return (
    <span className={`text-xs font-semibold whitespace-nowrap tabular-nums ${tone[state]}`}>
      {state === 'Resolved' ? 'Closed' : `${state} · ${text}`}
    </span>
  );
}

export function RmaStatusLabel({ status }: { status: RmaStatus }) {
  const tone: Record<RmaStatus, string> = {
    Requested: 'text-amber-700',
    Inspection: 'text-sky-700',
    Approved: 'text-[#0B3B8C]',
    'Replacement Dispatched': 'text-indigo-700',
    Completed: 'text-emerald-700',
    Denied: 'text-rose-700',
  };
  return <span className={`text-xs font-semibold whitespace-nowrap ${tone[status]}`}>{status}</span>;
}

export function TransferStatusLabel({ status }: { status: TransferStatus }) {
  const tone: Record<TransferStatus, string> = {
    Requested: 'text-amber-700',
    'In Transit': 'text-sky-700',
    Received: 'text-emerald-700',
    Cancelled: 'text-rose-700',
  };
  return <span className={`text-xs font-semibold whitespace-nowrap ${tone[status]}`}>{status}</span>;
}

export function StockHealthLabel({ health }: { health: StockHealth }) {
  const tone: Record<StockHealth, string> = {
    'In Stock': 'text-emerald-700',
    'Low Stock': 'text-amber-700',
    'Out of Stock': 'text-rose-700',
  };
  return <span className={`text-xs font-semibold whitespace-nowrap ${tone[health]}`}>{health}</span>;
}

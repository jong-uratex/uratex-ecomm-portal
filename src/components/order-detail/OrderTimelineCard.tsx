import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Headphones,
  Mail,
  MessageSquare,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Truck,
  XCircle,
} from 'lucide-react';
import { Order, OrderTimelineEvent } from '../../types/portal';
import { buildOrderTimeline, formatDateTime, groupTimelineByDate } from '../../utils/portalLogic';

interface OrderTimelineCardProps {
  order: Order;
  authorName: string;
  authorInitials: string;
  liveEvents: OrderTimelineEvent[];
  loadingEvents: boolean;
  canComment: boolean;
  onSyncTimeline: () => Promise<void>;
  onAddComment: (orderId: string, author: string, body: string) => void;
}

function renderEventIcon(type: OrderTimelineEvent['type']) {
  switch (type) {
    case 'comment':
    case 'note':
      return { Icon: MessageSquare, cls: 'text-[#0B3B8C] bg-blue-50 border-blue-200' };
    case 'payment':
      return { Icon: CreditCard, cls: 'text-emerald-600 bg-emerald-50 border-emerald-200' };
    case 'fulfillment':
      return { Icon: Truck, cls: 'text-sky-600 bg-sky-50 border-sky-200' };
    case 'tracking':
      return { Icon: AlertTriangle, cls: 'text-amber-600 bg-amber-50 border-amber-200' };
    case 'email':
      return { Icon: Mail, cls: 'text-slate-600 bg-slate-100 border-slate-200' };
    case 'rma':
      return { Icon: RotateCcw, cls: 'text-purple-600 bg-purple-50 border-purple-200' };
    case 'inquiry':
      return { Icon: Headphones, cls: 'text-indigo-600 bg-indigo-50 border-indigo-200' };
    case 'refund':
      return { Icon: RotateCcw, cls: 'text-rose-600 bg-rose-50 border-rose-200' };
    case 'cancel':
      return { Icon: XCircle, cls: 'text-rose-600 bg-rose-50 border-rose-200' };
    case 'risk':
      return { Icon: ShieldAlert, cls: 'text-amber-600 bg-amber-50 border-amber-200' };
    case 'edit':
      return { Icon: Pencil, cls: 'text-slate-600 bg-slate-100 border-slate-200' };
    default:
      return {
        Icon: () => <span className="w-2 h-2 rounded-full bg-slate-500 block" />,
        cls: 'text-slate-600 bg-white border-slate-300',
      };
  }
}

export function OrderTimelineCard({
  order,
  authorName,
  authorInitials,
  liveEvents,
  loadingEvents,
  canComment,
  onSyncTimeline,
  onAddComment,
}: OrderTimelineCardProps) {
  const [commentBody, setCommentBody] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const merged = buildOrderTimeline(order, liveEvents);
    return groupTimelineByDate(merged);
  }, [order, liveEvents]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = commentBody.trim();
    if (!trimmed) return;
    onAddComment(order.id, authorName, trimmed);
    setCommentBody('');
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Timeline</h2>
        <button
          type="button"
          onClick={() => void onSyncTimeline()}
          disabled={loadingEvents}
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingEvents ? 'animate-spin' : ''}`} />
          {loadingEvents ? 'Syncing...' : 'Sync timeline'}
        </button>
      </div>

      {canComment && (
        <div>
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs"
          >
            <div className="p-4 flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-[#0B3B8C] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {authorInitials}
              </div>
              <label htmlFor="order-timeline-comment" className="sr-only">
                Leave a comment on this order timeline
              </label>
              <textarea
                id="order-timeline-comment"
                rows={2}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder="Leave a comment..."
                className="w-full text-sm text-slate-800 placeholder:text-slate-400 resize-none focus:outline-none"
              />
            </div>
            <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => setCommentBody((prev) => `${prev}${prev ? ' ' : ''}@${order.customerName} `)}
                  className="hover:text-slate-800"
                >
                  @customer
                </button>
                <button
                  type="button"
                  onClick={() => setCommentBody((prev) => `${prev}${prev ? ' ' : ''}${order.id} `)}
                  className="hover:text-slate-800"
                >
                  #order
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCommentBody(
                      (prev) => `${prev}${prev ? ' ' : ''}Customer confirmed delivery schedule via call.`
                    )
                  }
                  className="hover:text-slate-800"
                >
                  Call confirmed
                </button>
              </div>
              <button
                type="submit"
                disabled={!commentBody.trim()}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-200 text-slate-600 enabled:bg-slate-900 enabled:text-white enabled:hover:bg-slate-800 transition-colors"
              >
                Post
              </button>
            </div>
          </form>
          <p className="text-[11px] text-slate-500 text-right mt-1.5">
            Only you and other staff can see comments
          </p>
        </div>
      )}

      <div className="space-y-5 pl-2">
        {groups.map((group) => (
          <div key={group.label} className="space-y-3">
            <h3 className="text-xs font-medium text-slate-500 pl-8">{group.label}</h3>
            <ul className="relative space-y-3 before:content-[''] before:absolute before:left-[13px] before:top-3 before:bottom-3 before:w-px before:bg-slate-200">
              {group.events.map((ev) => {
                const { Icon, cls } = renderEventIcon(ev.type);
                const hasDetail = Boolean(ev.detail && ev.detail.trim());
                const isComment = ev.type === 'comment' || ev.type === 'note';
                const expanded =
                  expandedIds[ev.id] !== undefined ? expandedIds[ev.id] : isComment;
                return (
                  <li key={ev.id} className="relative flex items-start gap-3">
                    <span
                      className={`relative z-10 w-7 h-7 rounded-md border flex items-center justify-center shrink-0 ${cls}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="flex-1 min-w-0 pt-0.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          {hasDetail ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedIds((prev) => ({ ...prev, [ev.id]: !expanded }))
                              }
                              className="inline-flex items-center gap-1 text-left text-xs font-medium text-slate-800 hover:text-slate-950"
                            >
                              <span>{ev.message}</span>
                              {expanded ? (
                                <ChevronUp className="w-3 h-3 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                              )}
                            </button>
                          ) : (
                            <p className="text-xs text-slate-800">{ev.message}</p>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                          {formatDateTime(ev.timestamp)}
                        </span>
                      </div>
                      {hasDetail && expanded && (
                        <div className="mt-1.5 px-3 py-2 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg">
                          {ev.detail}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

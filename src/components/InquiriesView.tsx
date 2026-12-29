import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Plus, Search, Send, X } from 'lucide-react';
import { CS_AGENTS } from '../data/seedData';
import {
  CannedReply,
  InquiryCategory,
  InquiryPriority,
  InquiryStatus,
  InquiryTicket,
  Order,
} from '../types/portal';
import { calculateSlaState, filterInquiries, formatDateTime } from '../utils/portalLogic';
import { InquiryStatusLabel, PriorityLabel, SlaStateLabel } from './StatusText';

interface InquiriesViewProps {
  inquiries: InquiryTicket[];
  orders: Order[];
  cannedReplies: CannedReply[];
  selectedTicketId: string | null;
  onSelectTicket: (ticketId: string | null) => void;
  onUpdateTicketMeta: (
    ticketId: string,
    updates: Partial<Pick<InquiryTicket, 'status' | 'priority' | 'assignee'>>
  ) => void;
  onAutoEscalateOverdue: () => void;
  onSendMessage: (
    ticketId: string,
    role: 'agent' | 'internal',
    senderName: string,
    body: string
  ) => void;
  onCreateTicket: (draft: {
    customerName: string;
    customerEmail: string;
    orderId?: string;
    channel: InquiryTicket['channel'];
    category: InquiryCategory;
    priority: InquiryPriority;
    subject: string;
    body: string;
    assignee: string;
  }) => void;
  onOpenOrder: (orderId: string) => void;
}

const STATUS_FILTERS: Array<InquiryStatus | 'All'> = [
  'All',
  'Open',
  'In Progress',
  'Waiting Customer',
  'Resolved',
];

export function InquiriesView({
  inquiries,
  orders,
  cannedReplies,
  selectedTicketId,
  onSelectTicket,
  onUpdateTicketMeta,
  onAutoEscalateOverdue,
  onSendMessage,
  onCreateTicket,
  onOpenOrder,
}: InquiriesViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<InquiryStatus | 'All'>('All');
  const [priorityFilter, setPriorityFilter] = useState<InquiryPriority | 'All'>('All');
  const [breachedOnly, setBreachedOnly] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [replyText, setReplyText] = useState('');
  const [replyMode, setReplyMode] = useState<'agent' | 'internal'>('agent');

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const breachedCount = useMemo(
    () =>
      inquiries.filter(
        (t) =>
          t.status !== 'Resolved' &&
          t.status !== 'Waiting Customer' &&
          calculateSlaState(t, nowMs).state === 'Breached'
      ).length,
    [inquiries, nowMs]
  );

  const filtered = useMemo(() => {
    const base = filterInquiries(inquiries, query, statusFilter, priorityFilter);
    if (!breachedOnly) return base;
    return base.filter(
      (t) =>
        t.status !== 'Resolved' &&
        t.status !== 'Waiting Customer' &&
        calculateSlaState(t, nowMs).state === 'Breached'
    );
  }, [inquiries, query, statusFilter, priorityFilter, breachedOnly, nowMs]);

  const activeTicket = useMemo(() => {
    if (selectedTicketId) {
      const found = inquiries.find((t) => t.id === selectedTicketId);
      if (found) return found;
    }
    return filtered[0] || null;
  }, [inquiries, filtered, selectedTicketId]);

  const activeSla = useMemo(
    () => (activeTicket ? calculateSlaState(activeTicket, nowMs) : null),
    [activeTicket, nowMs]
  );

  const linkedOrder = useMemo(
    () => (activeTicket?.orderId ? orders.find((o) => o.id === activeTicket.orderId) || null : null),
    [activeTicket, orders]
  );

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    onSendMessage(activeTicket.id, replyMode, CS_AGENTS[0], replyText.trim());
    setReplyText('');
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {STATUS_FILTERS.map((st) => {
            const count =
              st === 'All' ? inquiries.length : inquiries.filter((t) => t.status === st).length;
            return (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setBreachedOnly(false);
                  setStatusFilter(st);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  !breachedOnly && statusFilter === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st} <span className="text-slate-400 tabular-nums ml-1">{count}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setBreachedOnly((prev) => !prev)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              breachedOnly ? 'bg-white text-rose-700 shadow-sm' : 'text-rose-700 hover:text-rose-800'
            }`}
          >
            SLA Breached <span className="tabular-nums ml-1">{breachedCount}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {breachedCount > 0 && (
            <button
              type="button"
              onClick={onAutoEscalateOverdue}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Auto-escalate overdue
            </button>
          )}
          <label htmlFor="ticket-priority-filter" className="sr-only">
            Filter tickets by priority
          </label>
          <select
            id="ticket-priority-filter"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as InquiryPriority | 'All')}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="All">All priorities</option>
            <option value="Urgent">Urgent</option>
            <option value="High">High</option>
            <option value="Normal">Normal</option>
            <option value="Low">Low</option>
          </select>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New ticket
          </button>
        </div>
      </div>

      {/* Split-Pane Inbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-slate-200 bg-white rounded-lg overflow-hidden min-h-[580px]">
        {/* Left Queue */}
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
          <div className="p-3 border-b border-slate-200">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="ticket-search" className="sr-only">
                Search inquiry tickets
              </label>
              <input
                id="ticket-search"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search tickets, order ID, customer..."
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 overflow-y-auto max-h-[540px] flex-1">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No tickets match the selected filters.
              </div>
            ) : (
              filtered.map((ticket) => {
                const selected = activeTicket?.id === ticket.id;
                const sla = calculateSlaState(ticket, nowMs);
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => onSelectTicket(ticket.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B3B8C] ${
                      selected ? 'bg-[#0B3B8C]/[0.05]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-medium text-slate-700">{ticket.id}</span>
                      <PriorityLabel priority={ticket.priority} />
                    </div>
                    <p className="text-sm font-medium text-slate-900 mt-1 line-clamp-1">
                      {ticket.subject}
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="truncate">
                        {ticket.customerName} · {ticket.channel}
                      </span>
                      <InquiryStatusLabel status={ticket.status} />
                    </div>
                    {ticket.status !== 'Resolved' && (
                      <div className="mt-1 text-[11px]">
                        {ticket.status === 'Waiting Customer' ? (
                          <span className="text-slate-500">SLA paused · Waiting customer</span>
                        ) : (
                          <SlaStateLabel state={sla.state} text={sla.label} />
                        )}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Conversation & Ticket Controls */}
        <div className="lg:col-span-8 flex flex-col">
          {!activeTicket ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Select a customer inquiry ticket to view messages and respond.
            </div>
          ) : (
            <>
              <div className="p-5 border-b border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800">{activeTicket.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeTicket.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeTicket.channel}</span>
                      <span aria-hidden="true">·</span>
                      <span>SLA target {activeTicket.slaTargetHours}h</span>
                    </div>
                    {activeSla && activeTicket.status !== 'Resolved' && (
                      <div className="mt-1 text-xs">
                        {activeTicket.status === 'Waiting Customer' ? (
                          <span className="text-slate-500 font-medium">SLA paused · Waiting customer</span>
                        ) : (
                          <SlaStateLabel state={activeSla.state} text={activeSla.label} />
                        )}
                      </div>
                    )}
                    <h2 className="text-base font-semibold text-slate-900 mt-1">
                      {activeTicket.subject}
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {activeTicket.customerName} ({activeTicket.customerEmail})
                    </p>
                  </div>

                  {linkedOrder && (
                    <button
                      type="button"
                      onClick={() => onOpenOrder(linkedOrder.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B3B8C] bg-[#0B3B8C]/[0.06] rounded-lg hover:bg-[#0B3B8C]/[0.12] transition-colors whitespace-nowrap shrink-0"
                    >
                      Order {linkedOrder.id} ({linkedOrder.status})
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Ticket Meta Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="tkt-status-select" className="block text-[11px] font-medium text-slate-500 mb-1">
                      Ticket status
                    </label>
                    <select
                      id="tkt-status-select"
                      value={activeTicket.status}
                      onChange={(e) =>
                        onUpdateTicketMeta(activeTicket.id, {
                          status: e.target.value as InquiryStatus,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="Open">Open</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Waiting Customer">Waiting Customer</option>
                      <option value="Resolved">Resolved</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tkt-priority-select" className="block text-[11px] font-medium text-slate-500 mb-1">
                      Priority
                    </label>
                    <select
                      id="tkt-priority-select"
                      value={activeTicket.priority}
                      onChange={(e) =>
                        onUpdateTicketMeta(activeTicket.id, {
                          priority: e.target.value as InquiryPriority,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="Urgent">Urgent</option>
                      <option value="High">High</option>
                      <option value="Normal">Normal</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tkt-assignee-select" className="block text-[11px] font-medium text-slate-500 mb-1">
                      Assigned agent
                    </label>
                    <select
                      id="tkt-assignee-select"
                      value={activeTicket.assignee}
                      onChange={(e) =>
                        onUpdateTicketMeta(activeTicket.id, { assignee: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg"
                    >
                      {CS_AGENTS.map((agent) => (
                        <option key={agent} value={agent}>
                          {agent}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Conversation Thread */}
              <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[340px] bg-slate-50/50">
                {activeTicket.messages.map((msg) => {
                  const isCustomer = msg.senderRole === 'customer';
                  const isInternal = msg.senderRole === 'internal';
                  return (
                    <div
                      key={msg.id}
                      className={`p-3.5 rounded-lg border text-sm max-w-[90%] ${
                        isInternal
                          ? 'bg-amber-50 border-amber-200 text-amber-950 ml-auto'
                          : isCustomer
                            ? 'bg-white border-slate-200 text-slate-900'
                            : 'bg-[#0B3B8C] border-[#0B3B8C] text-white ml-auto'
                      }`}
                    >
                      <div
                        className={`flex items-center justify-between gap-4 text-[11px] mb-1 ${
                          isInternal
                            ? 'text-amber-800'
                            : isCustomer
                              ? 'text-slate-500'
                              : 'text-blue-100'
                        }`}
                      >
                        <span className="font-semibold">
                          {msg.senderName}
                          {isInternal ? ' · Internal note' : ''}
                        </span>
                        <span>{formatDateTime(msg.createdAt)}</span>
                      </div>
                      <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
                    </div>
                  );
                })}
              </div>

              {/* Reply Composer */}
              <form onSubmit={handleSend} className="p-4 border-t border-slate-200 bg-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setReplyMode('agent')}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        replyMode === 'agent' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Customer reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyMode('internal')}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        replyMode === 'internal' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Internal note
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="canned-template-select" className="sr-only">
                      Insert canned reply template
                    </label>
                    <select
                      id="canned-template-select"
                      value=""
                      onChange={(e) => {
                        const found = cannedReplies.find((c) => c.id === e.target.value);
                        if (found) setReplyText(found.body);
                      }}
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                    >
                      <option value="">Insert template...</option>
                      {cannedReplies.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <label htmlFor="ticket-reply-textarea" className="sr-only">
                  Compose reply or internal note
                </label>
                <textarea
                  id="ticket-reply-textarea"
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={
                    replyMode === 'internal'
                      ? 'Write an internal note visible only to the Uratex CS team...'
                      : 'Write a helpful response to the customer...'
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
                />
                <div className="flex items-center justify-end gap-2">
                  {activeTicket.status !== 'Resolved' && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateTicketMeta(activeTicket.id, { status: 'Resolved' })
                      }
                      className="px-3.5 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors"
                    >
                      Mark resolved
                    </button>
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {replyMode === 'internal' ? 'Save note' : 'Send reply'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>

      {showNewModal && (
        <NewTicketModal
          orders={orders}
          onClose={() => setShowNewModal(false)}
          onCreate={(draft) => {
            onCreateTicket(draft);
            setShowNewModal(false);
          }}
        />
      )}
    </div>
  );
}

function NewTicketModal({
  orders,
  onClose,
  onCreate,
}: {
  orders: Order[];
  onClose: () => void;
  onCreate: (draft: {
    customerName: string;
    customerEmail: string;
    orderId?: string;
    channel: InquiryTicket['channel'];
    category: InquiryCategory;
    priority: InquiryPriority;
    subject: string;
    body: string;
    assignee: string;
  }) => void;
}) {
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [orderId, setOrderId] = useState('');
  const [channel, setChannel] = useState<InquiryTicket['channel']>('Email');
  const [category, setCategory] = useState<InquiryCategory>('Order Tracking');
  const [priority, setPriority] = useState<InquiryPriority>('Normal');
  const [assignee, setAssignee] = useState<string>(CS_AGENTS[0]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !subject.trim() || !body.trim()) {
      setError('Customer name, subject, and message are required.');
      return;
    }
    onCreate({
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim() || 'customer@email.ph',
      orderId: orderId || undefined,
      channel,
      category,
      priority,
      subject: subject.trim(),
      body: body.trim(),
      assignee,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Create inquiry ticket">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">New customer inquiry ticket</h2>
          <button type="button" onClick={onClose} aria-label="Close new ticket modal" className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nt-name" className="block text-xs font-medium text-slate-600 mb-1">Customer name *</label>
              <input id="nt-name" type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
            </div>
            <div>
              <label htmlFor="nt-email" className="block text-xs font-medium text-slate-600 mb-1">Email</label>
              <input id="nt-email" type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label htmlFor="nt-order" className="block text-xs font-medium text-slate-600 mb-1">Linked order (optional)</label>
              <select id="nt-order" value={orderId} onChange={(e) => setOrderId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="">None</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} — {o.customerName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="nt-channel" className="block text-xs font-medium text-slate-600 mb-1">Channel</label>
              <select id="nt-channel" value={channel} onChange={(e) => setChannel(e.target.value as InquiryTicket['channel'])} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="Email">Email</option>
                <option value="Messenger">Messenger</option>
                <option value="Web Chat">Web Chat</option>
                <option value="Phone">Phone</option>
                <option value="Viber">Viber</option>
              </select>
            </div>
            <div>
              <label htmlFor="nt-category" className="block text-xs font-medium text-slate-600 mb-1">Category</label>
              <select id="nt-category" value={category} onChange={(e) => setCategory(e.target.value as InquiryCategory)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="Order Tracking">Order Tracking</option>
                <option value="Delivery Reschedule">Delivery Reschedule</option>
                <option value="Return / Exchange">Return / Exchange</option>
                <option value="Warranty Claim">Warranty Claim</option>
                <option value="Product Advice">Product Advice</option>
                <option value="Billing / Refund">Billing / Refund</option>
              </select>
            </div>
            <div>
              <label htmlFor="nt-priority" className="block text-xs font-medium text-slate-600 mb-1">Priority</label>
              <select id="nt-priority" value={priority} onChange={(e) => setPriority(e.target.value as InquiryPriority)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="Urgent">Urgent</option>
                <option value="High">High</option>
                <option value="Normal">Normal</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="nt-assignee" className="block text-xs font-medium text-slate-600 mb-1">Assign to</label>
            <select id="nt-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white">
              {CS_AGENTS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="nt-subject" className="block text-xs font-medium text-slate-600 mb-1">Subject *</label>
            <input id="nt-subject" type="text" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
          </div>
          <div>
            <label htmlFor="nt-body" className="block text-xs font-medium text-slate-600 mb-1">Customer message *</label>
            <textarea id="nt-body" rows={3} value={body} onChange={(e) => setBody(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg">
              Create ticket
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

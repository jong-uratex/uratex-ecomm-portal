import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { CS_AGENTS } from '../data/seedData';
import {
  CustomerNote,
  CustomerProfile,
  InquiryTicket,
  Order,
  RmaClaim,
} from '../types/portal';
import {
  buildCustomerDirectory,
  formatDateTime,
  formatPhp,
  formatShortDate,
} from '../utils/portalLogic';
import { InquiryStatusLabel, OrderStatusLabel, RmaStatusLabel } from './StatusText';

interface CustomersViewProps {
  orders: Order[];
  inquiries: InquiryTicket[];
  rmaClaims: RmaClaim[];
  customerNotes: CustomerNote[];
  onAddCustomerNote: (customerEmail: string, author: string, body: string) => void;
  onOpenOrder: (orderId: string) => void;
  onOpenTicket: (ticketId: string) => void;
}

function getCustomerKey(email: string, name: string): string {
  return email.trim().toLowerCase() || name.trim().toLowerCase();
}

export function CustomersView({
  orders,
  inquiries,
  rmaClaims,
  customerNotes,
  onAddCustomerNote,
  onOpenOrder,
  onOpenTicket,
}: CustomersViewProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'vip' | 'repeat'>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const directory = useMemo(
    () => buildCustomerDirectory(orders, inquiries, rmaClaims, customerNotes),
    [orders, inquiries, rmaClaims, customerNotes]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return directory.filter((cust) => {
      if (filterMode === 'vip' && !cust.isVip) return false;
      if (filterMode === 'repeat' && !cust.repeatIssueFlag) return false;
      if (!q) return true;
      return (
        cust.name.toLowerCase().includes(q) ||
        cust.email.toLowerCase().includes(q) ||
        cust.city.toLowerCase().includes(q) ||
        cust.orders.some((o) => o.id.toLowerCase().includes(q))
      );
    });
  }, [directory, query, filterMode]);

  const selectedCustomer = useMemo(() => {
    if (!selectedKey) return null;
    return directory.find((c) => getCustomerKey(c.email, c.name) === selectedKey) || null;
  }, [directory, selectedKey]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {[
            { id: 'all' as const, label: 'All customers', count: directory.length },
            { id: 'vip' as const, label: 'High-value', count: directory.filter((c) => c.isVip).length },
            { id: 'repeat' as const, label: 'Repeat issues', count: directory.filter((c) => c.repeatIssueFlag).length },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filterMode === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label} <span className="text-slate-400 tabular-nums ml-1">{tab.count}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="customer-search" className="sr-only">
            Search customer directory
          </label>
          <input
            id="customer-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email, city, or order ID..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20 focus:border-[#0B3B8C]"
          />
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="text-left px-5 py-3">Customer</th>
                <th className="text-left px-3 py-3">Location</th>
                <th className="text-right px-3 py-3">Orders</th>
                <th className="text-right px-3 py-3">Lifetime Value</th>
                <th className="text-left px-3 py-3">Support History</th>
                <th className="text-left px-3 py-3">Flags</th>
                <th className="text-right px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                    No customers match your current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((cust) => {
                  const custKey = getCustomerKey(cust.email, cust.name);
                  return (
                  <tr key={custKey} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedKey(custKey)}
                        className="font-medium text-slate-900 hover:text-[#0B3B8C] hover:underline"
                      >
                        {cust.name}
                      </button>
                      <p className="text-xs text-slate-500">{cust.email}</p>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-700">
                      {cust.city} · {cust.region}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                      {cust.orderCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {formatPhp(cust.lifetimeValuePhp)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                      {cust.openTicketCount} open / {cust.totalTicketCount} {cust.totalTicketCount === 1 ? 'ticket' : 'tickets'}
                      {cust.rmaCount > 0 && ` · ${cust.rmaCount} RMA`}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs">
                      {cust.isVip && <span className="font-semibold text-[#0B3B8C]">High-value</span>}
                      {cust.isVip && cust.repeatIssueFlag && <span className="text-slate-300 mx-1.5">·</span>}
                      {cust.repeatIssueFlag && <span className="font-semibold text-amber-700">Repeat follow-up</span>}
                      {!cust.isVip && !cust.repeatIssueFlag && <span className="text-slate-400">Standard</span>}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedKey(custKey)}
                        className="text-xs font-medium text-[#0B3B8C] hover:underline"
                      >
                        View profile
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

      {selectedCustomer && (
        <CustomerProfileDrawer
          profile={selectedCustomer}
          onClose={() => setSelectedKey(null)}
          onAddNote={(body) =>
            onAddCustomerNote(
              selectedCustomer.email.trim() || selectedCustomer.name.trim(),
              CS_AGENTS[0],
              body
            )
          }
          onOpenOrder={onOpenOrder}
          onOpenTicket={onOpenTicket}
        />
      )}
    </div>
  );
}

function CustomerProfileDrawer({
  profile,
  onClose,
  onAddNote,
  onOpenOrder,
  onOpenTicket,
}: {
  profile: CustomerProfile;
  onClose: () => void;
  onAddNote: (body: string) => void;
  onOpenOrder: (orderId: string) => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const [noteBody, setNoteBody] = useState('');

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    onAddNote(noteBody.trim());
    setNoteBody('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35" role="dialog" aria-modal="true" aria-label={`Customer profile for ${profile.name}`}>
      <button type="button" onClick={onClose} className="flex-1 cursor-default" aria-label="Close customer profile backdrop" />
      <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-slate-200 shadow-2xl flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 sticky top-0 bg-white z-10">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{profile.name}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {profile.email} {profile.phone ? `· ${profile.phone}` : ''} · {profile.city}, {profile.region}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close customer profile" className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Summary Metrics */}
          <div className="grid grid-cols-3 gap-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-xs text-slate-500">Lifetime value</p>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatPhp(profile.lifetimeValuePhp)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Orders</p>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {profile.orderCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Tickets / RMAs</p>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {profile.totalTicketCount} / {profile.rmaCount}
              </p>
            </div>
          </div>

          {/* Orders */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500">Order history</h3>
            {profile.orders.length === 0 ? (
              <p className="text-xs text-slate-500">No orders linked yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {profile.orders.map((ord) => (
                  <div key={ord.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenOrder(ord.id);
                        }}
                        className="font-mono text-xs font-semibold text-[#0B3B8C] hover:underline"
                      >
                        {ord.id}
                      </button>
                      <p className="text-xs text-slate-500">
                        {formatShortDate(ord.createdAt)} · {ord.items[0]?.name || 'Order'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {formatPhp(ord.totalPhp)}
                      </p>
                      <OrderStatusLabel status={ord.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Tickets */}
          <section className="space-y-2.5 border-t border-slate-200 pt-5">
            <h3 className="text-xs font-semibold text-slate-500">Support inquiries</h3>
            {profile.tickets.length === 0 ? (
              <p className="text-xs text-slate-500">No support tickets logged.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {profile.tickets.map((t) => (
                  <div key={t.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenTicket(t.id);
                        }}
                        className="font-mono text-xs font-semibold text-[#0B3B8C] hover:underline"
                      >
                        {t.id}
                      </button>
                      <p className="text-xs text-slate-700 truncate">{t.subject}</p>
                    </div>
                    <InquiryStatusLabel status={t.status} />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* RMAs */}
          {profile.rmas.length > 0 && (
            <section className="space-y-2.5 border-t border-slate-200 pt-5">
              <h3 className="text-xs font-semibold text-slate-500">Returns & warranty claims</h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {profile.rmas.map((r) => (
                  <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-slate-900">{r.id}</p>
                      <p className="text-xs text-slate-600 truncate">{r.type} · {r.productName}</p>
                    </div>
                    <RmaStatusLabel status={r.status} />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Account notes */}
          <section className="space-y-3 border-t border-slate-200 pt-5">
            <h3 className="text-xs font-semibold text-slate-500">Customer account notes</h3>
            <div className="space-y-2">
              {profile.notes.length === 0 ? (
                <p className="text-xs text-slate-500">No saved customer notes yet.</p>
              ) : (
                profile.notes.map((n) => (
                  <div key={n.id} className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <p className="text-xs text-slate-800">{n.body}</p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {n.author} · {formatDateTime(n.createdAt)}
                    </p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleSubmit} className="flex gap-2">
              <label htmlFor="customer-note-input" className="sr-only">
                Add customer note
              </label>
              <input
                id="customer-note-input"
                type="text"
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Log delivery preference or VIP handling note..."
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <button type="submit" className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800">
                Save note
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}

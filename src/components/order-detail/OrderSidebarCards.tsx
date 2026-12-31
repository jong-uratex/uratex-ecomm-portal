import { FormEvent, useState } from 'react';
import { Pencil, Plus, ShieldCheck, Tag, X } from 'lucide-react';
import { Order, OrderAdditionalDetail } from '../../types/portal';

interface OrderSidebarCardsProps {
  order: Order;
  customerOrderCount: number;
  authorName: string;
  canEdit: boolean;
  canComment: boolean;
  onUpdateOrder: (
    orderId: string,
    updates: Partial<Pick<Order, 'shippingAddress' | 'billingAddress' | 'tags' | 'additionalDetails'>>
  ) => Promise<void>;
  onAddOrderNote: (orderId: string, author: string, body: string) => void;
}

export function OrderSidebarCards({
  order,
  customerOrderCount,
  authorName,
  canEdit,
  canComment,
  onUpdateOrder,
  onAddOrderNote,
}: OrderSidebarCardsProps) {
  const [editingNote, setEditingNote] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [editingAddress, setEditingAddress] = useState(false);
  const [shippingAddress, setShippingAddress] = useState(order.shippingAddress);
  const [billingAddress, setBillingAddress] = useState(order.billingAddress || '');
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsDraft, setDetailsDraft] = useState<OrderAdditionalDetail[]>(
    order.additionalDetails || []
  );
  const [newTag, setNewTag] = useState('');

  const handleNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    onAddOrderNote(order.id, authorName, noteInput.trim());
    setNoteInput('');
    setEditingNote(false);
  };

  const handleSaveAddress = async (e: FormEvent) => {
    e.preventDefault();
    await onUpdateOrder(order.id, {
      shippingAddress: shippingAddress.trim() || order.shippingAddress,
      billingAddress: billingAddress.trim() || undefined,
    });
    setEditingAddress(false);
  };

  const handleSaveDetails = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = detailsDraft.filter((d) => d.name.trim() && d.value.trim());
    await onUpdateOrder(order.id, { additionalDetails: cleaned });
    setEditingDetails(false);
  };

  const handleAddTag = async (e: FormEvent) => {
    e.preventDefault();
    const tag = newTag.trim();
    if (!tag || order.tags.includes(tag)) return;
    await onUpdateOrder(order.id, { tags: [...order.tags, tag] });
    setNewTag('');
  };

  const handleRemoveTag = async (tag: string) => {
    await onUpdateOrder(order.id, { tags: order.tags.filter((t) => t !== tag) });
  };

  const risk = order.fraudRisk || 'Low';

  return (
    <aside className="space-y-4">
      {/* Customer */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <h3 className="text-xs font-semibold text-slate-900">Customer</h3>
        <div>
          <p className="text-sm font-medium text-[#0B3B8C]">{order.customerName}</p>
          <p className="text-xs text-slate-500">
            {customerOrderCount} order{customerOrderCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="pt-2 border-t border-slate-100 text-xs text-slate-700 space-y-1">
          <p className="break-all">{order.customerEmail}</p>
          <p className="font-mono text-slate-600">{order.customerPhone || 'No phone'}</p>
        </div>
      </section>

      {/* Notes */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900">Notes</h3>
          {canComment && (
            <button
              type="button"
              aria-label="Add order note"
              onClick={() => setEditingNote((prev) => !prev)}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {order.notes.length === 0 ? (
          <p className="text-xs text-slate-500">No notes from customer.</p>
        ) : (
          <ul className="space-y-1.5 text-xs text-slate-700">
            {order.notes.slice(-3).map((n) => (
              <li key={n.id} className="bg-slate-50 border border-slate-100 rounded-md px-2.5 py-2">
                <p>{n.body}</p>
                <p className="text-[11px] text-slate-400 mt-1">{n.author}</p>
              </li>
            ))}
          </ul>
        )}
        {editingNote && (
          <form onSubmit={handleNoteSubmit} className="space-y-2 pt-1">
            <textarea
              rows={2}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Write internal order note..."
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNote(false)}
                className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md"
              >
                Save note
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Shipping & Billing Address */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900">Shipping and billing address</h3>
          {canEdit && (
            <button
              type="button"
              aria-label="Edit addresses"
              onClick={() => {
                setShippingAddress(order.shippingAddress);
                setBillingAddress(order.billingAddress || '');
                setEditingAddress((prev) => !prev);
              }}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {!editingAddress ? (
          <div className="text-xs text-slate-700 space-y-2.5">
            <div>
              <p className="font-medium text-slate-900">{order.customerName}</p>
              <p>{order.shippingAddress}</p>
              <p className="text-slate-500">
                {order.city} · {order.region}
              </p>
              {order.customerPhone && <p className="font-mono text-slate-600 mt-0.5">{order.customerPhone}</p>}
            </div>
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] font-medium text-slate-500">Billing address</p>
              <p className="mt-0.5">
                {order.billingAddress && order.billingAddress !== order.shippingAddress
                  ? order.billingAddress
                  : 'Same as shipping address'}
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveAddress} className="space-y-2">
            <div>
              <label htmlFor="sb-ship" className="block text-[11px] font-medium text-slate-600 mb-1">
                Shipping address
              </label>
              <textarea
                id="sb-ship"
                rows={2}
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="sb-bill" className="block text-[11px] font-medium text-slate-600 mb-1">
                Billing address (blank = same)
              </label>
              <textarea
                id="sb-bill"
                rows={2}
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingAddress(false)}
                className="px-2.5 py-1 text-xs text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md"
              >
                Save
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Additional details */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900">Additional details</h3>
          {canEdit && (
            <button
              type="button"
              aria-label="Edit additional details"
              onClick={() => {
                setDetailsDraft(order.additionalDetails || [{ name: '', value: '' }]);
                setEditingDetails((prev) => !prev);
              }}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {!editingDetails ? (
          order.additionalDetails && order.additionalDetails.length > 0 ? (
            <dl className="space-y-1.5 text-xs">
              {order.additionalDetails.map((item) => (
                <div key={item.name} className="flex items-start justify-between gap-2">
                  <dt className="text-slate-500">{item.name}</dt>
                  <dd className="font-medium text-slate-800 text-right">{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-slate-500">No additional details recorded.</p>
          )
        ) : (
          <form onSubmit={handleSaveDetails} className="space-y-2">
            {detailsDraft.map((row, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  placeholder="Key"
                  value={row.name}
                  onChange={(e) =>
                    setDetailsDraft((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, name: e.target.value } : d))
                    )
                  }
                  className="w-24 px-2 py-1 text-xs border border-slate-200 rounded-md"
                />
                <input
                  type="text"
                  placeholder="Value"
                  value={row.value}
                  onChange={(e) =>
                    setDetailsDraft((prev) =>
                      prev.map((d, i) => (i === idx ? { ...d, value: e.target.value } : d))
                    )
                  }
                  className="flex-1 min-w-0 px-2 py-1 text-xs border border-slate-200 rounded-md"
                />
                <button
                  type="button"
                  onClick={() => setDetailsDraft((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-slate-400 hover:text-rose-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setDetailsDraft((prev) => [...prev, { name: '', value: '' }])}
              className="text-xs font-medium text-[#0B3B8C] hover:underline"
            >
              + Add row
            </button>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingDetails(false)}
                className="px-2.5 py-1 text-xs text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 rounded-md"
              >
                Save
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Tags */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-slate-400" />
          <h3 className="text-xs font-semibold text-slate-900">Tags</h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {order.tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-slate-100 text-slate-700 rounded-md"
            >
              {tag}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void handleRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>
        {canEdit && (
          <form onSubmit={handleAddTag} className="flex items-center gap-1.5">
            <input
              type="text"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              placeholder="Add tag..."
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              aria-label="Add tag"
              className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-600"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>
        )}
      </section>

      {/* Conversion & risk */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
        <h3 className="text-xs font-semibold text-slate-900">Conversion &amp; risk</h3>
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-700">
            <ShieldCheck
              className={`w-3.5 h-3.5 ${
                risk === 'High'
                  ? 'text-rose-600'
                  : risk === 'Medium'
                    ? 'text-amber-600'
                    : 'text-emerald-600'
              }`}
            />
            Fraud risk
          </span>
          <span
            className={`font-semibold ${
              risk === 'High'
                ? 'text-rose-700'
                : risk === 'Medium'
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}
          >
            {risk}
          </span>
        </div>
        <p className="text-[11px] text-slate-500">
          Channel: {order.salesChannel || 'Online Store'} · {order.paymentMethod}
        </p>
        {order.replacementForOrderId && (
          <p className="text-[11px] font-medium text-purple-700">
            Warranty replacement for {order.replacementForOrderId}
          </p>
        )}
      </section>
    </aside>
  );
}

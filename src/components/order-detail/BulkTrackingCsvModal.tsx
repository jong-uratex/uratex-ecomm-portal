import { ChangeEvent, useMemo, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { Order } from '../../types/portal';
import { parseBulkTrackingCsv, ParsedTrackingRow } from '../../utils/trackingCsv';

interface BulkTrackingCsvModalProps {
  orders: Order[];
  onApplyRows: (rows: ParsedTrackingRow[]) => Promise<void>;
  onClose: () => void;
}

const SAMPLE_CSV = `order_id,courier,tracking_number,tracking_url
#URX-10481,Uratex Dedicated Fleet,URXF-2026-9901,
#URX-10482,Lalamove,LLM-2026-7741,`;

export function BulkTrackingCsvModal({ orders, onApplyRows, onClose }: BulkTrackingCsvModalProps) {
  const [csvText, setCsvText] = useState('');
  const [applying, setApplying] = useState(false);

  const parsed = useMemo(() => parseBulkTrackingCsv(csvText, orders), [csvText, orders]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text.slice(0, 200000));
  };

  const handleApply = async () => {
    const matched = parsed.rows.filter((r) => r.status === 'matched');
    if (matched.length === 0) return;
    setApplying(true);
    try {
      await onApplyRows(matched);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Bulk courier tracking CSV upload</h2>
            <p className="text-xs text-slate-500">
              Match tracking numbers to orders and mark them fulfilled in one step
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk tracking upload"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Choose CSV file
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => setCsvText(SAMPLE_CSV)}
              className="text-xs font-medium text-[#0B3B8C] hover:underline"
            >
              Load example format
            </button>
          </div>

          <div>
            <label htmlFor="bulk-tracking-textarea" className="block text-xs font-medium text-slate-700 mb-1">
              Or paste CSV rows (<span className="font-mono">order_id,courier,tracking_number,tracking_url</span>)
            </label>
            <textarea
              id="bulk-tracking-textarea"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="#URX-10481,Uratex Dedicated Fleet,URXF-2026-9901,https://..."
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20"
            />
          </div>

          {parsed.rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="font-semibold text-emerald-700 tabular-nums">
                  {parsed.matchedCount} matched
                </span>
                <span className="font-medium text-amber-700 tabular-nums">
                  {parsed.unmatchedCount} unmatched
                </span>
                <span className="font-medium text-rose-700 tabular-nums">
                  {parsed.invalidCount} invalid
                </span>
              </div>
              <div className="border border-slate-200 rounded-lg overflow-hidden max-h-60 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">Line</th>
                      <th className="text-left px-3 py-2">Order ID</th>
                      <th className="text-left px-3 py-2">Courier</th>
                      <th className="text-left px-3 py-2">Tracking #</th>
                      <th className="text-left px-3 py-2">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsed.rows.map((row) => (
                      <tr key={row.lineNumber}>
                        <td className="px-3 py-1.5 font-mono text-slate-400">{row.lineNumber}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-800">
                          {row.matchedOrderId || row.rawOrderId}
                        </td>
                        <td className="px-3 py-1.5 text-slate-700">{row.courier || '—'}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-700">{row.trackingNumber || '—'}</td>
                        <td className="px-3 py-1.5">
                          <span
                            className={`font-medium ${
                              row.status === 'matched'
                                ? 'text-emerald-700'
                                : row.status === 'unmatched'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                            }`}
                          >
                            {row.status === 'matched' ? 'Ready' : row.reason || row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={applying || parsed.matchedCount === 0}
            onClick={() => void handleApply()}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            {applying ? 'Applying...' : `Apply ${parsed.matchedCount} tracking update(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}

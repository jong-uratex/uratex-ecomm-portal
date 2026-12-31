import { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface KpiCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'danger';
}

const VALUE_TONE: Record<NonNullable<KpiCardProps['tone']>, string> = {
  default: 'text-slate-900',
  brand: 'text-[#0B3B8C]',
  success: 'text-emerald-700',
  warning: 'text-amber-700',
  danger: 'text-rose-700',
};

export function KpiStrip({ items }: { items: KpiCardProps[] }) {
  return (
    <section
      className={`grid grid-cols-2 ${
        items.length >= 5
          ? 'lg:grid-cols-5'
          : items.length === 3
            ? 'lg:grid-cols-3'
            : 'lg:grid-cols-4'
      } gap-3`}
    >
      {items.map((item) => (
        <div key={item.label} className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500 truncate">{item.label}</p>
          <p
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              VALUE_TONE[item.tone || 'default']
            }`}
          >
            {item.value}
          </p>
          {item.subtext && (
            <p className="mt-1 text-[11px] text-slate-500 tabular-nums truncate">{item.subtext}</p>
          )}
        </div>
      ))}
    </section>
  );
}

export function ReportCard({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`bg-white border border-slate-200 rounded-lg p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function ReportTableCard({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function EmptyChartState({ message = 'No records match the selected filters.' }: { message?: string }) {
  return (
    <div className="h-[220px] flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
      {message}
    </div>
  );
}

export function TablePagination({
  page,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (next: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 no-print">
      <span className="tabular-nums">
        Showing <strong className="text-slate-900">{start}–{end}</strong> of{' '}
        <strong className="text-slate-900">{totalItems.toLocaleString('en-US')}</strong>
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Prev
        </button>
        <span className="px-2 font-mono tabular-nums text-slate-700">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

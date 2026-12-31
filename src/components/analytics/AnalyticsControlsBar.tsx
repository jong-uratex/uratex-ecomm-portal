import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { DeliveryRegion } from '../../types/portal';
import { AnalyticsDatePreset, AnalyticsFilters } from '../../utils/analyticsReports';

interface AnalyticsControlsBarProps {
  filters: AnalyticsFilters;
  availableYears: string[];
  activePeriodLabel: string;
  canExport: boolean;
  exportLabel: string;
  onChangeFilters: (next: AnalyticsFilters) => void;
  onExportCurrentCsv: () => void;
  onExportShiftSummary: () => void;
}

const REGIONS: Array<DeliveryRegion | 'All'> = ['All', 'Metro Manila', 'Luzon', 'Visayas', 'Mindanao'];

export function AnalyticsControlsBar({
  filters,
  availableYears,
  activePeriodLabel,
  canExport,
  exportLabel,
  onChangeFilters,
  onExportCurrentCsv,
  onExportShiftSummary,
}: AnalyticsControlsBarProps) {
  const yearPresets = availableYears.filter((y) => ['2026', '2025', '2024', '2023'].includes(y));

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3 no-print">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Date preset dropdown for scalability across 2023-2026 */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
                { id: '90d', label: '90D' },
                { id: 'ytd', label: 'YTD' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeFilters({ ...filters, preset: opt.id })}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filters.preset === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by year or custom range"
            value={
              yearPresets.includes(filters.preset) || filters.preset === 'custom'
                ? filters.preset
                : ''
            }
            onChange={(e) => {
              const val = e.target.value as AnalyticsDatePreset | '';
              if (!val) return;
              onChangeFilters({ ...filters, preset: val });
            }}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20"
          >
            <option value="">Year / custom...</option>
            {yearPresets.map((yr) => (
              <option key={yr} value={yr}>
                Full year {yr}
              </option>
            ))}
            <option value="custom">Custom date range</option>
          </select>

          <select
            aria-label="Filter by region"
            value={filters.region}
            onChange={(e) =>
              onChangeFilters({ ...filters, region: e.target.value as DeliveryRegion | 'All' })
            }
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B3B8C]/20"
          >
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r === 'All' ? 'All PH regions' : r}
              </option>
            ))}
          </select>

          <span className="text-[11px] text-slate-500 pl-1">
            Scope: <strong className="text-slate-700 font-medium">{activePeriodLabel}</strong>
            {filters.region !== 'All' ? ` · ${filters.region}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canExport && (
            <>
              <button
                type="button"
                onClick={onExportShiftSummary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B3B8C] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Shift summary
              </button>
              <button
                type="button"
                onClick={onExportCurrentCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B3B8C] rounded-lg hover:bg-[#082B66] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {exportLabel}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      {filters.preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-xs">
          <label className="flex items-center gap-1.5 text-slate-600">
            From
            <input
              type="date"
              value={filters.customStart || ''}
              onChange={(e) => onChangeFilters({ ...filters, customStart: e.target.value })}
              className="px-2 py-1 border border-slate-200 rounded-md text-slate-800"
            />
          </label>
          <label className="flex items-center gap-1.5 text-slate-600">
            To
            <input
              type="date"
              value={filters.customEnd || ''}
              onChange={(e) => onChangeFilters({ ...filters, customEnd: e.target.value })}
              className="px-2 py-1 border border-slate-200 rounded-md text-slate-800"
            />
          </label>
        </div>
      )}
    </div>
  );
}

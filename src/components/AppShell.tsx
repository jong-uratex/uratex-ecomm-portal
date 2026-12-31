import { ReactNode, useEffect, useState } from 'react';
import {
  BarChart3,
  Boxes,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  PackageSearch,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShoppingBag,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { IMAGES, STORE_DOMAIN } from '../data/seedData';
import { AuthUser, PortalView, ShopifyStatusResponse } from '../types/portal';
import { ANALYTICS_REPORTS, AnalyticsReportId } from '../utils/analyticsReports';
import { canAccessView, getRoleDisplayLabel, hasPermission } from '../utils/rbac';

interface AppShellProps {
  activeView: PortalView;
  onNavigate: (view: PortalView) => void;
  activeAnalyticsReport?: AnalyticsReportId;
  onSelectAnalyticsReport?: (report: AnalyticsReportId) => void;
  openOrdersCount: number;
  openInquiriesCount: number;
  openRmaCount: number;
  lowStockCount: number;
  d1Bound: boolean;
  d1SaveStatus?: 'idle' | 'saving' | 'saved' | 'error';
  d1SaveError?: string | null;
  shopifyStatus: ShopifyStatusResponse | null;
  toastMessage: string | null;
  onDismissToast: () => void;
  headerActionLabel: string | null;
  onHeaderAction: () => void;
  currentUser: AuthUser;
  onLogout: () => void;
  onOpenChangePassword: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: PortalView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'tracking', label: 'Tracking', icon: PackageSearch },
  { id: 'inquiries', label: 'Inquiries', icon: MessageSquareText },
  { id: 'rma', label: 'Returns & RMA', icon: RotateCcw },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'users', label: 'Users', icon: UserCog },
  { id: 'security', label: 'Security', icon: ShieldAlert },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const VIEW_TITLES: Record<PortalView, { title: string; subtitle: string }> = {
  overview: {
    title: 'Operations overview',
    subtitle: STORE_DOMAIN,
  },
  orders: {
    title: 'Order management',
    subtitle: 'Search, bulk-dispatch, fulfill, refund, or cancel Shopify orders',
  },
  tracking: {
    title: 'Delivery tracking',
    subtitle: 'Monitor active shipments across Luzon, Visayas, and Mindanao',
  },
  inquiries: {
    title: 'Customer inquiries',
    subtitle: 'Ticket queue, live SLA breach timers, and auto-escalation',
  },
  rma: {
    title: 'Returns & warranty RMA',
    subtitle: 'Track returns, size exchanges, transit defects, and 10-year warranty claims',
  },
  customers: {
    title: 'Customer directory',
    subtitle: 'Lifetime value, order history, repeat-issue flags, and support notes',
  },
  inventory: {
    title: 'Inventory & auditing',
    subtitle: 'Shopify stock levels, multi-hub transfers, and physical cycle count audits',
  },
  analytics: {
    title: 'Performance analytics',
    subtitle: 'Courier SLA, SKU reorder forecast, channel breakdowns, and shift summary',
  },
  users: {
    title: 'User management',
    subtitle: 'Manage portal accounts, RBAC roles, and access permissions',
  },
  security: {
    title: 'Security tools',
    subtitle: 'Live Traffic monitor, IP firewall blocklist, and D1 security audit log',
  },
  settings: {
    title: 'Settings & Shopify token',
    subtitle: 'Store credentials, access token generator, Cloudflare D1, webhooks, and templates',
  },
};

export function AppShell({
  activeView,
  onNavigate,
  activeAnalyticsReport = 'overview',
  onSelectAnalyticsReport,
  openOrdersCount,
  openInquiriesCount,
  openRmaCount,
  lowStockCount,
  d1Bound,
  d1SaveStatus = 'idle',
  d1SaveError = null,
  shopifyStatus,
  toastMessage,
  onDismissToast,
  headerActionLabel,
  onHeaderAction,
  currentUser,
  onLogout,
  onOpenChangePassword,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeView]);

  const countForNav = (id: PortalView) => {
    if (id === 'orders') return openOrdersCount;
    if (id === 'inquiries') return openInquiriesCount;
    if (id === 'rma') return openRmaCount;
    if (id === 'inventory') return lowStockCount;
    return null;
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      {/* Brand mark */}
      <div className="px-5 h-16 flex items-center justify-between border-b border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('overview');
            setMobileMenuOpen(false);
          }}
          className="text-left whitespace-nowrap shrink-0"
        >
          <span className="font-display text-base font-bold tracking-tight text-[#0B3B8C]">
            Uratex Ecomm Portal
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="Portal sections" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.filter((item) => canAccessView(currentUser, item.id)).map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          const badgeCount = countForNav(item.id);
          return (
            <div key={item.id}>
              <button
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0B3B8C]/[0.08] text-[#0B3B8C]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {badgeCount !== null && badgeCount > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                    {badgeCount}
                  </span>
                )}
              </button>
              {item.id === 'analytics' && active && onSelectAnalyticsReport && (
                <div className="mt-1 ml-5 pl-3 border-l border-slate-200 space-y-0.5">
                  {ANALYTICS_REPORTS.map((rep) => {
                    const repActive = activeAnalyticsReport === rep.id;
                    return (
                      <button
                        key={rep.id}
                        type="button"
                        onClick={() => {
                          onSelectAnalyticsReport(rep.id);
                          setMobileMenuOpen(false);
                        }}
                        aria-current={repActive ? 'page' : undefined}
                        className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md transition-colors truncate ${
                          repActive
                            ? 'text-[#0B3B8C] font-semibold bg-[#0B3B8C]/[0.06]'
                            : 'text-slate-500 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                      >
                        {rep.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Store & Profile Footer */}
      <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
        <div className="text-xs text-slate-500 space-y-0.5">
          <p className="font-medium text-slate-700 truncate">{STORE_DOMAIN}</p>
          <p
            title={d1SaveError || undefined}
            className={
              d1SaveStatus === 'error'
                ? 'text-rose-700 font-medium'
                : d1SaveStatus === 'saving'
                  ? 'text-amber-700'
                  : undefined
            }
          >
            {!d1Bound
              ? 'Local workspace mode'
              : d1SaveStatus === 'error'
                ? 'D1 save failed'
                : d1SaveStatus === 'saving'
                  ? 'Saving to D1...'
                  : 'Cloudflare D1 synced'}
          </p>
          {shopifyStatus?.connected && <p className="text-emerald-700">Shopify live sync active</p>}
        </div>
        <div className="flex items-center gap-2.5 pt-2 border-t border-slate-100">
          {currentUser.email.toLowerCase() === 'jenor.ricafort@uratex.com.ph' ? (
            <img
              src={IMAGES.managerAvatar}
              alt={currentUser.fullName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-[#0B3B8C]/10 text-[#0B3B8C] flex items-center justify-center text-xs font-bold shrink-0">
              {currentUser.fullName
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0] || '')
                .join('')
                .toUpperCase() || 'U'}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-900 truncate">{currentUser.fullName}</p>
            <p className="text-[11px] text-slate-500 truncate">{getRoleDisplayLabel(currentUser)}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => {
              onOpenChangePassword();
              setMobileMenuOpen(false);
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Account
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onLogout();
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  const activeReportMeta =
    activeView === 'analytics'
      ? ANALYTICS_REPORTS.find((r) => r.id === activeAnalyticsReport)
      : undefined;
  const meta = activeReportMeta
    ? {
        title: `Analytics — ${activeReportMeta.label}`,
        subtitle: activeReportMeta.description,
      }
    : VIEW_TITLES[activeView];

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 fixed inset-y-0 left-0 z-30">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-slate-900/40">
          <div className="w-[260px] max-w-[85vw] h-full">{renderSidebarContent()}</div>
          <button
            type="button"
            className="flex-1"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close mobile menu backdrop"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-[248px] flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 text-slate-600 hover:bg-slate-100 rounded-lg shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {meta.title}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate hidden sm:block">
                {meta.subtitle}
              </p>
            </div>
          </div>

          {headerActionLabel && (
            <button
              type="button"
              onClick={onHeaderAction}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {headerActionLabel}
            </button>
          )}
          {!headerActionLabel && !hasPermission(currentUser, 'workspace:write') && (
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
              Read-only access
            </span>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {d1SaveStatus === 'error' && d1SaveError && (
            <div
              role="alert"
              className="mb-4 px-4 py-2.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg"
            >
              <strong className="font-semibold">Cloudflare D1 save failed:</strong> {d1SaveError}
            </div>
          )}
          {toastMessage && (
            <div
              role="status"
              className="mb-4 px-4 py-2.5 bg-slate-900 text-white text-xs rounded-lg flex items-center justify-between gap-4"
            >
              <span>{toastMessage}</span>
              <button
                type="button"
                onClick={onDismissToast}
                aria-label="Dismiss notification"
                className="text-slate-300 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

import { ReactNode, useState } from 'react';
import {
  BarChart3,
  Boxes,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  PackageSearch,
  Settings,
  ShoppingBag,
  X,
} from 'lucide-react';
import { IMAGES, STORE_DOMAIN } from '../data/seedData';
import { PortalView, ShopifyStatusResponse } from '../types/portal';

interface AppShellProps {
  activeView: PortalView;
  onNavigate: (view: PortalView) => void;
  openOrdersCount: number;
  openInquiriesCount: number;
  lowStockCount: number;
  shopifyStatus: ShopifyStatusResponse | null;
  toastMessage: string | null;
  onDismissToast: () => void;
  headerActionLabel: string;
  onHeaderAction: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: PortalView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'tracking', label: 'Tracking', icon: PackageSearch },
  { id: 'inquiries', label: 'Inquiries', icon: MessageSquareText },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Shopify Sync', icon: Settings },
];

const VIEW_TITLES: Record<PortalView, { title: string; subtitle: string }> = {
  overview: {
    title: 'Operations overview',
    subtitle: STORE_DOMAIN,
  },
  orders: {
    title: 'Order management',
    subtitle: 'Search, modify, fulfill, or cancel Shopify orders',
  },
  tracking: {
    title: 'Delivery tracking',
    subtitle: 'Monitor active shipments across Luzon, Visayas, and Mindanao',
  },
  inquiries: {
    title: 'Customer inquiries',
    subtitle: 'Ticket queue, SLA tracking, and order-linked replies',
  },
  inventory: {
    title: 'Inventory control',
    subtitle: 'Live stock counts and hub adjustment history',
  },
  analytics: {
    title: 'Performance analytics',
    subtitle: 'Resolution time, order volume, and Uratex stock insights',
  },
  settings: {
    title: 'Shopify sync & settings',
    subtitle: 'Store integration, response templates, and workspace preferences',
  },
};

export function AppShell({
  activeView,
  onNavigate,
  openOrdersCount,
  openInquiriesCount,
  lowStockCount,
  shopifyStatus,
  toastMessage,
  onDismissToast,
  headerActionLabel,
  onHeaderAction,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const countForNav = (id: PortalView) => {
    if (id === 'orders') return openOrdersCount;
    if (id === 'inquiries') return openInquiriesCount;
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
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          const badgeCount = countForNav(item.id);
          return (
            <button
              key={item.id}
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
          );
        })}
      </nav>

      {/* Store & Profile Footer */}
      <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
        <div className="text-xs text-slate-500 space-y-0.5">
          <p className="font-medium text-slate-700 truncate">{STORE_DOMAIN}</p>
          <p>{shopifyStatus?.connected ? 'Shopify live sync active' : 'Local workspace mode'}</p>
        </div>
        <div className="flex items-center gap-2.5 pt-2 border-t border-slate-100">
          <img
            src={IMAGES.managerAvatar}
            alt="Jenor Ricafort"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">Jenor Ricafort</p>
            <p className="text-[11px] text-slate-500 truncate">Customer Service Lead</p>
          </div>
        </div>
      </div>
    </div>
  );

  const meta = VIEW_TITLES[activeView];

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

          <button
            type="button"
            onClick={onHeaderAction}
            className="px-3.5 py-2 text-xs font-medium text-white bg-[#0B3B8C] hover:bg-[#082B66] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {headerActionLabel}
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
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

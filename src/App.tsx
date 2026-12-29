import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AnalyticsView } from './components/AnalyticsView';
import { InquiriesView } from './components/InquiriesView';
import { InventoryView } from './components/InventoryView';
import { OrdersView } from './components/OrdersView';
import { OverviewView } from './components/OverviewView';
import { SettingsView } from './components/SettingsView';
import { TrackingView } from './components/TrackingView';
import { CS_AGENTS } from './data/seedData';
import {
  DeliveryRegion,
  InquiryCategory,
  InquiryPriority,
  InquiryTicket,
  Order,
  PortalState,
  PortalView,
  ShopifyStatusResponse,
} from './types/portal';
import { applyStockAdjustment, calculateDashboardKpis } from './utils/portalLogic';
import {
  cancelShopifyOrder,
  fetchShopifyStatus,
  patchShopifyOrder,
  triggerShopifySync,
} from './utils/shopifyApi';
import { loadPortalState, resetPortalState, savePortalState } from './utils/storage';

export default function App() {
  const [portalState, setPortalState] = useState<PortalState>(() => loadPortalState());
  const [activeView, setActiveView] = useState<PortalView>('overview');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [shopifyStatus, setShopifyStatus] = useState<ShopifyStatusResponse | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4500);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    savePortalState(portalState);
  }, [portalState]);

  const refreshShopifyStatus = useCallback(async () => {
    const status = await fetchShopifyStatus();
    setShopifyStatus(status);
  }, []);

  useEffect(() => {
    void refreshShopifyStatus();
  }, [refreshShopifyStatus]);

  const kpis = useMemo(
    () =>
      calculateDashboardKpis(portalState.orders, portalState.inquiries, portalState.inventory),
    [portalState.orders, portalState.inquiries, portalState.inventory]
  );

  const handleSyncShopify = useCallback(async () => {
    setIsSyncing(true);
    try {
      const result = await triggerShopifySync();
      const nowIso = result.syncedAt || new Date().toISOString();
      setPortalState((prev) => {
        if (result.live && Array.isArray(result.orders) && result.orders.length > 0) {
          const incomingIds = new Set(result.orders.map((o) => o.id));
          const merged = [
            ...(result.orders as Order[]),
            ...prev.orders.filter((existing) => !incomingIds.has(existing.id)),
          ];
          return { ...prev, orders: merged, lastSyncedAt: nowIso };
        }
        return { ...prev, lastSyncedAt: nowIso };
      });
      notify(result.message);
      await refreshShopifyStatus();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reach Shopify sync endpoint.');
    } finally {
      setIsSyncing(false);
    }
  }, [notify, refreshShopifyStatus]);

  const handleUpdateOrder = useCallback(
    async (
      orderId: string,
      updates: Partial<Pick<Order, 'status' | 'courier' | 'trackingNumber' | 'shippingAddress' | 'eta'>>
    ) => {
      const existing = portalState.orders.find((o) => o.id === orderId);
      if (!existing) return;

      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const nextHistory =
            updates.status && updates.status !== o.status
              ? [
                  ...o.trackingHistory,
                  {
                    id: `t-${Date.now()}`,
                    stage: `Status updated to ${updates.status}`,
                    location: updates.courier || o.courier,
                    timestamp: nowIso,
                    detail: updates.trackingNumber
                      ? `Tracking: ${updates.trackingNumber}`
                      : 'Updated by Customer Service team.',
                  },
                ]
              : o.trackingHistory;
          return { ...o, ...updates, trackingHistory: nextHistory };
        }),
      }));

      try {
        const res = await patchShopifyOrder(existing.shopifyOrderId, {
          shippingAddress: updates.shippingAddress,
        });
        notify(`Order ${orderId} updated. ${res.live ? 'Pushed to Shopify.' : 'Saved to workspace.'}`);
      } catch {
        notify(`Order ${orderId} updated locally; Shopify push will retry on next sync.`);
      }
    },
    [portalState.orders, notify]
  );

  const handleAddOrderNote = useCallback(
    (orderId: string, author: string, body: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                notes: [
                  ...o.notes,
                  { id: `n-${Date.now()}`, author, body, createdAt: nowIso },
                ],
              }
            : o
        ),
      }));
      notify(`Note added to ${orderId}.`);
    },
    [notify]
  );

  const handleCancelOrder = useCallback(
    async (orderId: string, reason: string, restock: boolean) => {
      const existing = portalState.orders.find((o) => o.id === orderId);
      if (!existing) return;

      const nowIso = new Date().toISOString();
      setPortalState((prev) => {
        let nextInventory = prev.inventory;
        let nextLogs = prev.stockLogs;

        if (restock) {
          existing.items.forEach((line) => {
            const adj = applyStockAdjustment(nextInventory, line.sku, line.quantity, nowIso);
            if (adj) {
              nextInventory = adj.updatedItems;
              nextLogs = [
                {
                  id: `log-${Date.now()}-${line.sku}`,
                  sku: line.sku,
                  productName: line.name,
                  delta: line.quantity,
                  previousQty: adj.previousQty,
                  newQty: adj.newQty,
                  reason: `Cancelled Order ${orderId} Restock`,
                  actor: CS_AGENTS[0],
                  createdAt: nowIso,
                },
                ...nextLogs,
              ];
            }
          });
        }

        return {
          ...prev,
          inventory: nextInventory,
          stockLogs: nextLogs,
          orders: prev.orders.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  status: 'Cancelled',
                  paymentStatus: 'refunded',
                  eta: 'Cancelled',
                  cancelReason: reason,
                  trackingHistory: [
                    ...o.trackingHistory,
                    {
                      id: `t-cancel-${Date.now()}`,
                      stage: 'Cancelled',
                      location: 'CS Desk',
                      timestamp: nowIso,
                      detail: `Reason: ${reason}${restock ? ' · Items restocked' : ''}.`,
                    },
                  ],
                }
              : o
          ),
        };
      });

      try {
        const res = await cancelShopifyOrder(existing.shopifyOrderId, { reason, restock });
        notify(`Order ${orderId} cancelled. ${res.live ? 'Synced to Shopify.' : ''}`);
      } catch {
        notify(`Order ${orderId} cancelled in workspace.`);
      }
    },
    [portalState.orders, notify]
  );

  const handleCreateOrder = useCallback(
    (draft: {
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      shippingAddress: string;
      city: string;
      region: DeliveryRegion;
      productName: string;
      sku: string;
      quantity: number;
      unitPricePhp: number;
      paymentMethod: string;
    }) => {
      const nextNum = 10483 + portalState.orders.length;
      const nowIso = new Date().toISOString();
      const newOrder: Order = {
        id: `#URX-${nextNum}`,
        shopifyOrderId: String(589234150 + portalState.orders.length),
        customerName: draft.customerName,
        customerEmail: draft.customerEmail,
        customerPhone: draft.customerPhone,
        createdAt: nowIso,
        totalPhp: draft.quantity * draft.unitPricePhp,
        paymentMethod: draft.paymentMethod,
        paymentStatus: draft.paymentMethod === 'COD' ? 'pending' : 'paid',
        status: 'Pending',
        shippingAddress: draft.shippingAddress,
        city: draft.city,
        region: draft.region,
        courier: 'Uratex Dedicated Fleet',
        trackingNumber: '',
        eta: 'Pending dispatch confirmation',
        items: [
          {
            sku: draft.sku,
            name: draft.productName,
            variant: 'Standard',
            quantity: draft.quantity,
            unitPricePhp: draft.unitPricePhp,
          },
        ],
        notes: [],
        tags: ['Manual Entry'],
        trackingHistory: [
          {
            id: `t-new-${Date.now()}`,
            stage: 'Order Created',
            location: 'Uratex Ecomm Portal',
            timestamp: nowIso,
            detail: 'Created manually by Customer Service.',
          },
        ],
        source: 'workspace',
      };

      setPortalState((prev) => ({
        ...prev,
        orders: [newOrder, ...prev.orders],
      }));
      setSelectedOrderId(newOrder.id);
      notify(`Created order ${newOrder.id} for ${newOrder.customerName}.`);
    },
    [portalState.orders.length, notify]
  );

  const handleUpdateTicketMeta = useCallback(
    (
      ticketId: string,
      updates: Partial<Pick<InquiryTicket, 'status' | 'priority' | 'assignee'>>
    ) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        inquiries: prev.inquiries.map((t) => {
          if (t.id !== ticketId) return t;
          const nextStatus = updates.status ?? t.status;
          return {
            ...t,
            ...updates,
            updatedAt: nowIso,
            resolvedAt: nextStatus === 'Resolved' ? t.resolvedAt || nowIso : undefined,
          };
        }),
      }));
      notify(`Updated ticket ${ticketId}.`);
    },
    [notify]
  );

  const handleSendTicketMessage = useCallback(
    (ticketId: string, role: 'agent' | 'internal', senderName: string, body: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => ({
        ...prev,
        inquiries: prev.inquiries.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                status: role === 'agent' && t.status === 'Open' ? 'In Progress' : t.status,
                updatedAt: nowIso,
                messages: [
                  ...t.messages,
                  { id: `m-${Date.now()}`, senderName, senderRole: role, body, createdAt: nowIso },
                ],
              }
            : t
        ),
      }));
      notify(role === 'internal' ? `Internal note saved on ${ticketId}.` : `Reply sent on ${ticketId}.`);
    },
    [notify]
  );

  const handleCreateTicket = useCallback(
    (draft: {
      customerName: string;
      customerEmail: string;
      orderId?: string;
      channel: InquiryTicket['channel'];
      category: InquiryCategory;
      priority: InquiryPriority;
      subject: string;
      body: string;
      assignee: string;
    }) => {
      const nowIso = new Date().toISOString();
      const newId = `TKT-${2042 + portalState.inquiries.length}`;
      const ticket: InquiryTicket = {
        id: newId,
        orderId: draft.orderId,
        customerName: draft.customerName,
        customerEmail: draft.customerEmail,
        channel: draft.channel,
        category: draft.category,
        subject: draft.subject,
        status: 'Open',
        priority: draft.priority,
        assignee: draft.assignee,
        createdAt: nowIso,
        updatedAt: nowIso,
        slaTargetHours: draft.priority === 'Urgent' ? 4 : draft.priority === 'High' ? 6 : 12,
        messages: [
          {
            id: `m-${Date.now()}`,
            senderName: draft.customerName,
            senderRole: 'customer',
            body: draft.body,
            createdAt: nowIso,
          },
        ],
      };
      setPortalState((prev) => ({
        ...prev,
        inquiries: [ticket, ...prev.inquiries],
      }));
      setSelectedTicketId(ticket.id);
      notify(`Created ticket ${ticket.id}.`);
    },
    [portalState.inquiries.length, notify]
  );

  const handleAdjustStock = useCallback(
    (sku: string, delta: number, reason: string) => {
      const nowIso = new Date().toISOString();
      setPortalState((prev) => {
        const res = applyStockAdjustment(prev.inventory, sku, delta, nowIso);
        if (!res) return prev;
        const item = prev.inventory.find((i) => i.sku === sku);
        return {
          ...prev,
          inventory: res.updatedItems,
          stockLogs: [
            {
              id: `log-${Date.now()}`,
              sku,
              productName: item ? `${item.name} (${item.sizeVariant})` : sku,
              delta,
              previousQty: res.previousQty,
              newQty: res.newQty,
              reason,
              actor: CS_AGENTS[0],
              createdAt: nowIso,
            },
            ...prev.stockLogs,
          ],
        };
      });
      notify(`Stock updated for ${sku} (${delta >= 0 ? `+${delta}` : delta}).`);
    },
    [notify]
  );

  const handleAddCannedReply = useCallback(
    (title: string, category: InquiryCategory, body: string) => {
      setPortalState((prev) => ({
        ...prev,
        cannedReplies: [
          ...prev.cannedReplies,
          { id: `cr-${Date.now()}`, title, category, body },
        ],
      }));
      notify(`Saved template "${title}".`);
    },
    [notify]
  );

  const handleDeleteCannedReply = useCallback((id: string) => {
    setPortalState((prev) => ({
      ...prev,
      cannedReplies: prev.cannedReplies.filter((c) => c.id !== id),
    }));
  }, []);

  const handleResetWorkspace = useCallback(() => {
    const fresh = resetPortalState();
    setPortalState(fresh);
    setSelectedOrderId(null);
    setSelectedTicketId(null);
    notify('Workspace reset to default Uratex Philippines dataset.');
  }, [notify]);

  const headerAction =
    activeView === 'inquiries'
      ? { label: 'View orders', onClick: () => setActiveView('orders') }
      : { label: isSyncing ? 'Syncing...' : 'Sync Shopify', onClick: () => void handleSyncShopify() };

  return (
    <AppShell
      activeView={activeView}
      onNavigate={setActiveView}
      openOrdersCount={kpis.openOrders}
      openInquiriesCount={kpis.openInquiries}
      lowStockCount={kpis.lowStockSkus}
      shopifyStatus={shopifyStatus}
      toastMessage={toastMessage}
      onDismissToast={() => setToastMessage(null)}
      headerActionLabel={headerAction.label}
      onHeaderAction={headerAction.onClick}
    >
      {activeView === 'overview' && (
        <OverviewView
          orders={portalState.orders}
          inquiries={portalState.inquiries}
          inventory={portalState.inventory}
          onNavigate={setActiveView}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
          onSelectTicket={(ticketId) => {
            setSelectedTicketId(ticketId);
            setActiveView('inquiries');
          }}
        />
      )}

      {activeView === 'orders' && (
        <OrdersView
          orders={portalState.orders}
          selectedOrderId={selectedOrderId}
          onSelectOrder={setSelectedOrderId}
          onUpdateOrder={handleUpdateOrder}
          onAddOrderNote={handleAddOrderNote}
          onCancelOrder={handleCancelOrder}
          onCreateOrder={handleCreateOrder}
        />
      )}

      {activeView === 'tracking' && (
        <TrackingView
          orders={portalState.orders}
          onInspectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
        />
      )}

      {activeView === 'inquiries' && (
        <InquiriesView
          inquiries={portalState.inquiries}
          orders={portalState.orders}
          cannedReplies={portalState.cannedReplies}
          selectedTicketId={selectedTicketId}
          onSelectTicket={setSelectedTicketId}
          onUpdateTicketMeta={handleUpdateTicketMeta}
          onSendMessage={handleSendTicketMessage}
          onCreateTicket={handleCreateTicket}
          onOpenOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setActiveView('orders');
          }}
        />
      )}

      {activeView === 'inventory' && (
        <InventoryView
          inventory={portalState.inventory}
          stockLogs={portalState.stockLogs}
          onAdjustStock={handleAdjustStock}
        />
      )}

      {activeView === 'analytics' && (
        <AnalyticsView
          orders={portalState.orders}
          inquiries={portalState.inquiries}
          inventory={portalState.inventory}
        />
      )}

      {activeView === 'settings' && (
        <SettingsView
          shopifyStatus={shopifyStatus}
          lastSyncedAt={portalState.lastSyncedAt}
          isSyncing={isSyncing}
          cannedReplies={portalState.cannedReplies}
          onRefreshStatus={refreshShopifyStatus}
          onSyncShopify={handleSyncShopify}
          onAddCannedReply={handleAddCannedReply}
          onDeleteCannedReply={handleDeleteCannedReply}
          onResetWorkspace={handleResetWorkspace}
        />
      )}
    </AppShell>
  );
}

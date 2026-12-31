export type PortalView =
  | 'overview'
  | 'orders'
  | 'tracking'
  | 'inquiries'
  | 'rma'
  | 'customers'
  | 'inventory'
  | 'analytics'
  | 'users'
  | 'security'
  | 'settings';

export type OrderStatus =
  | 'Pending'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled'
  | 'Returned';

export type FulfillmentStatus =
  | 'Unfulfilled'
  | 'Partially fulfilled'
  | 'Fulfilled'
  | 'Restocked'
  | 'Scheduled'
  | 'On hold';

export type DeliveryRegion = 'Metro Manila' | 'Luzon' | 'Visayas' | 'Mindanao';

export type WarehouseHub =
  | 'Valenzuela Main Hub'
  | 'Calamba South Hub'
  | 'Mandaue Cebu Hub'
  | 'Davao Hub';

export type StockHealth = 'In Stock' | 'Low Stock' | 'Out of Stock';

export type InquiryStatus = 'Open' | 'In Progress' | 'Waiting Customer' | 'Resolved';

export type InquiryPriority = 'Urgent' | 'High' | 'Normal' | 'Low';

export type SlaState = 'On Track' | 'At Risk' | 'Breached' | 'Resolved';

export type InquiryCategory =
  | 'Order Tracking'
  | 'Return / Exchange'
  | 'Warranty Claim'
  | 'Product Advice'
  | 'Billing / Refund'
  | 'Delivery Reschedule';

export type RmaType = '10-Year Warranty' | 'Return' | 'Size Exchange' | 'Transit Defect';

export type RmaStatus =
  | 'Requested'
  | 'Inspection'
  | 'Approved'
  | 'Replacement Dispatched'
  | 'Completed'
  | 'Denied';

export type TransferStatus = 'Requested' | 'In Transit' | 'Received' | 'Cancelled';

export interface OrderNote {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface OrderRefund {
  id: string;
  amountPhp: number;
  reason: string;
  restock: boolean;
  actor: string;
  source: 'shopify' | 'workspace';
  createdAt: string;
}

export interface OrderLineItemProperty {
  name: string;
  value: string;
}

export interface OrderAdditionalDetail {
  name: string;
  value: string;
}

export interface OrderTimelineEvent {
  id: string;
  type:
    | 'comment'
    | 'payment'
    | 'fulfillment'
    | 'email'
    | 'risk'
    | 'note'
    | 'system'
    | 'refund'
    | 'cancel'
    | 'edit'
    | 'rma'
    | 'inquiry'
    | 'tracking';
  message: string;
  detail?: string;
  author?: string;
  timestamp: string;
  source?: 'shopify' | 'workspace';
}

export interface OrderFulfillmentItem {
  sku: string;
  name: string;
  quantity: number;
}

export interface OrderFulfillmentRecord {
  id: string;
  createdAt: string;
  courier: string;
  trackingNumber: string;
  trackingUrl?: string;
  location?: string;
  notifyCustomer: boolean;
  fulfilledBy: string;
  items: OrderFulfillmentItem[];
}

export interface TrackingExceptionInfo {
  code: 'Failed Delivery' | 'Address Issue' | 'Courier Delay' | 'Damaged in Transit' | 'Other';
  note: string;
  flaggedAt: string;
  flaggedBy: string;
  resolvedAt?: string;
}

export interface OrderLineItem {
  sku: string;
  name: string;
  variant: string;
  quantity: number;
  fulfilledQty?: number;
  unitPricePhp: number;
  imageUrl?: string;
  properties?: OrderLineItemProperty[];
}

export interface TrackingEvent {
  id: string;
  stage: string;
  location: string;
  timestamp: string;
  detail: string;
}

export interface Order {
  id: string;
  shopifyOrderId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  createdAt: string;
  deliveredAt?: string;
  totalPhp: number;
  subtotalPhp?: number;
  shippingFeePhp?: number;
  taxPhp?: number;
  taxesIncluded?: boolean;
  totalWeightKg?: number;
  refundedPhp?: number;
  refunds?: OrderRefund[];
  paymentMethod: string;
  paymentStatus: 'paid' | 'pending' | 'refunded' | 'partially_refunded';
  status: OrderStatus;
  fulfillmentStatus?: FulfillmentStatus;
  salesChannel?: string;
  shippingMethod?: string;
  fulfillmentLocation?: string;
  fulfillBy?: string;
  shippingAddress: string;
  billingAddress?: string;
  city: string;
  region: DeliveryRegion;
  courier: string;
  trackingNumber: string;
  trackingUrl?: string;
  eta: string;
  cancelReason?: string;
  confirmationNumber?: string;
  checkoutId?: string;
  fraudRisk?: 'Low' | 'Medium' | 'High';
  customerOrdersCount?: number;
  additionalDetails?: OrderAdditionalDetail[];
  timeline?: OrderTimelineEvent[];
  fulfillments?: OrderFulfillmentRecord[];
  trackingException?: TrackingExceptionInfo;
  replacementForOrderId?: string;
  items: OrderLineItem[];
  notes: OrderNote[];
  tags: string[];
  trackingHistory: TrackingEvent[];
  source: 'shopify' | 'workspace';
}

export interface TicketMessage {
  id: string;
  senderName: string;
  senderRole: 'customer' | 'agent' | 'internal';
  body: string;
  createdAt: string;
}

export interface InquiryTicket {
  id: string;
  orderId?: string;
  customerName: string;
  customerEmail: string;
  channel: 'Email' | 'Messenger' | 'Web Chat' | 'Phone' | 'Viber';
  category: InquiryCategory;
  subject: string;
  status: InquiryStatus;
  priority: InquiryPriority;
  assignee: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  slaTargetHours: number;
  escalatedAt?: string;
  messages: TicketMessage[];
}

export interface RmaClaim {
  id: string;
  orderId: string;
  customerName: string;
  customerEmail: string;
  sku: string;
  productName: string;
  type: RmaType;
  status: RmaStatus;
  reason: string;
  pickupDate?: string;
  replacementTracking?: string;
  replacementOrderId?: string;
  resolutionNotes: string;
  assignee: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockAdjustmentLog {
  id: string;
  sku: string;
  productName: string;
  delta: number;
  previousQty: number;
  newQty: number;
  reason: string;
  actor: string;
  createdAt: string;
}

export interface StockTransfer {
  id: string;
  sku: string;
  productName: string;
  quantity: number;
  fromHub: WarehouseHub;
  toHub: WarehouseHub;
  status: TransferStatus;
  requestedBy: string;
  referenceNote: string;
  createdAt: string;
  updatedAt: string;
  receivedAt?: string;
}

export interface AuditLine {
  sku: string;
  productName: string;
  systemQty: number;
  countedQty: number;
  varianceUnits: number;
  unitPricePhp: number;
  varianceValuePhp: number;
  reasonCode: 'Match' | 'Shrinkage / Loss' | 'Unlogged Restock' | 'Damaged / Scrap' | 'Picking Error';
}

export interface InventoryAuditSession {
  id: string;
  warehouse: WarehouseHub;
  auditor: string;
  status: 'Committed';
  createdAt: string;
  totalVarianceUnits: number;
  totalVarianceValuePhp: number;
  notes: string;
  lines: AuditLine[];
}

export interface CustomerNote {
  id: string;
  customerEmail: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface CustomerProfile {
  email: string;
  name: string;
  phone: string;
  city: string;
  region: DeliveryRegion;
  lifetimeValuePhp: number;
  orderCount: number;
  openTicketCount: number;
  totalTicketCount: number;
  rmaCount: number;
  repeatIssueFlag: boolean;
  isVip: boolean;
  lastOrderDate: string;
  orders: Order[];
  tickets: InquiryTicket[];
  rmas: RmaClaim[];
  notes: CustomerNote[];
}

export interface WebhookEventSummary {
  id: string;
  topic: string;
  shopifyDomain: string;
  orderRef: string;
  receivedAt: string;
  status?: 'synced' | 'failed' | 'ignored';
  syncedResource?: 'order' | 'product' | 'event';
  errorMessage?: string;
  retryCount?: number;
  lastRetriedAt?: string;
}

export interface InventoryItem {
  sku: string;
  name: string;
  category: 'Orthocare' | 'Foam Mattresses' | 'Specialty Mattresses' | 'Pillows & Accessories' | 'Bed Frames';
  sizeVariant: string;
  warehouse: WarehouseHub;
  onHand: number;
  reserved: number;
  reorderPoint: number;
  unitPricePhp: number;
  imageUrl?: string;
  lastRestocked: string;
}

export interface CannedReply {
  id: string;
  title: string;
  category: InquiryCategory;
  body: string;
}

export interface ShopifyStatusResponse {
  configured: boolean;
  connected: boolean;
  mode: 'live' | 'local-workspace' | 'error';
  storeDomain: string;
  apiVersion: string;
  webhookSecretConfigured?: boolean;
  hasReadAllOrdersScope?: boolean | null;
  tokenScope?: string;
  shopName?: string;
  currency?: string;
  timezone?: string;
  message: string;
}

export interface ShopifyCredentialsStatus {
  d1Bound: boolean;
  encryptionEnabled: boolean;
  source: 'd1' | 'env' | 'memory' | 'none';
  storeUrl: string;
  apiVersion: string;
  clientId: string;
  hasClientSecret: boolean;
  clientSecretLast4: string;
  hasAccessToken: boolean;
  tokenPrefix: string;
  tokenLast4: string;
  tokenScope: string;
  tokenExpiresIn: number | null;
  tokenExpiresAt: string | null;
  tokenGeneratedAt: string | null;
  hasRefreshToken?: boolean;
  refreshTokenSource?: 'shopify' | 'portal' | 'none';
  refreshTokenPrefix?: string;
  refreshTokenLast4?: string;
  refreshTokenIssuedAt?: string | null;
  lastRefreshedAt?: string | null;
  refreshCount?: number;
  updatedAt: string | null;
  message?: string;
}

export interface PortalState {
  orders: Order[];
  inquiries: InquiryTicket[];
  inventory: InventoryItem[];
  stockLogs: StockAdjustmentLog[];
  cannedReplies: CannedReply[];
  rmaClaims: RmaClaim[];
  stockTransfers: StockTransfer[];
  auditSessions: InventoryAuditSession[];
  customerNotes: CustomerNote[];
  lastSyncedAt: string;
}

export type UserRole = 'admin' | 'manager' | 'agent' | 'viewer';

export type Permission =
  | 'workspace:read'
  | 'workspace:write'
  | 'orders:edit'
  | 'orders:fulfill'
  | 'orders:cancel'
  | 'orders:refund'
  | 'orders:export'
  | 'inquiries:resolve'
  | 'inquiries:templates'
  | 'rma:manage'
  | 'rma:approve'
  | 'customers:notes'
  | 'inventory:manage'
  | 'inventory:transfer'
  | 'inventory:audit'
  | 'analytics:view'
  | 'analytics:export'
  | 'shopify:sync'
  | 'shopify:credentials'
  | 'users:manage'
  | 'roles:manage'
  | 'settings:view'
  | 'workspace:reset';

export interface RbacRoleDefinition {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  baseRole: UserRole;
  permissions: Permission[];
}

export interface RbacConfig {
  roles: RbacRoleDefinition[];
  userRoleOverrides: Record<string, string>;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  roleId?: string;
  roleName?: string;
  permissions?: Permission[];
  isActive: boolean;
  createdBy: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
  permissions?: Permission[];
}

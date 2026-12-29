export type PortalView =
  | 'overview'
  | 'orders'
  | 'tracking'
  | 'inquiries'
  | 'inventory'
  | 'analytics'
  | 'settings';

export type OrderStatus =
  | 'Pending'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled'
  | 'Returned';

export type DeliveryRegion = 'Metro Manila' | 'Luzon' | 'Visayas' | 'Mindanao';

export type StockHealth = 'In Stock' | 'Low Stock' | 'Out of Stock';

export type InquiryStatus = 'Open' | 'In Progress' | 'Waiting Customer' | 'Resolved';

export type InquiryPriority = 'Urgent' | 'High' | 'Normal' | 'Low';

export type InquiryCategory =
  | 'Order Tracking'
  | 'Return / Exchange'
  | 'Warranty Claim'
  | 'Product Advice'
  | 'Billing / Refund'
  | 'Delivery Reschedule';

export interface OrderNote {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface OrderLineItem {
  sku: string;
  name: string;
  variant: string;
  quantity: number;
  unitPricePhp: number;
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
  totalPhp: number;
  paymentMethod: string;
  paymentStatus: 'paid' | 'pending' | 'refunded' | 'partially_refunded';
  status: OrderStatus;
  shippingAddress: string;
  city: string;
  region: DeliveryRegion;
  courier: string;
  trackingNumber: string;
  eta: string;
  cancelReason?: string;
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
  messages: TicketMessage[];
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

export interface InventoryItem {
  sku: string;
  name: string;
  category: 'Orthocare' | 'Foam Mattresses' | 'Specialty Mattresses' | 'Pillows & Accessories' | 'Bed Frames';
  sizeVariant: string;
  warehouse: 'Valenzuela Main Hub' | 'Calamba South Hub' | 'Mandaue Cebu Hub' | 'Davao Hub';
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
  shopName?: string;
  currency?: string;
  timezone?: string;
  message: string;
}

export interface PortalState {
  orders: Order[];
  inquiries: InquiryTicket[];
  inventory: InventoryItem[];
  stockLogs: StockAdjustmentLog[];
  cannedReplies: CannedReply[];
  lastSyncedAt: string;
}

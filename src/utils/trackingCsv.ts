import { Order } from '../types/portal';

export interface ParsedTrackingRow {
  lineNumber: number;
  rawOrderId: string;
  matchedOrderId: string | null;
  courier: string;
  trackingNumber: string;
  trackingUrl: string;
  status: 'matched' | 'unmatched' | 'invalid';
  reason?: string;
}

export interface BulkTrackingCsvResult {
  rows: ParsedTrackingRow[];
  matchedCount: number;
  unmatchedCount: number;
  invalidCount: number;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function sanitizeHttpsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function parseBulkTrackingCsv(csvText: string, orders: Order[]): BulkTrackingCsvResult {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { rows: [], matchedCount: 0, unmatchedCount: 0, invalidCount: 0 };
  }

  const orderIndex = new Map<string, Order>();
  for (const order of orders) {
    orderIndex.set(order.id.toLowerCase(), order);
    orderIndex.set(order.id.replace(/^#/, '').toLowerCase(), order);
    if (order.shopifyOrderId) {
      orderIndex.set(order.shopifyOrderId.toLowerCase(), order);
    }
  }

  const firstCells = parseCsvLine(lines[0]).map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const hasHeader =
    firstCells.some((c) => c.includes('order')) && firstCells.some((c) => c.includes('tracking'));

  let orderIdx = 0;
  let courierIdx = 1;
  let trackingIdx = 2;
  let urlIdx = 3;
  let startLine = 0;

  if (hasHeader) {
    startLine = 1;
    orderIdx = firstCells.findIndex((c) => c === 'orderid' || c === 'order' || c === 'name');
    courierIdx = firstCells.findIndex((c) => c.includes('courier') || c.includes('carrier'));
    trackingIdx = firstCells.findIndex(
      (c) => c === 'trackingnumber' || c === 'tracking' || c === 'waybill' || c === 'awb'
    );
    urlIdx = firstCells.findIndex((c) => c.includes('url') || c.includes('link'));
    if (orderIdx < 0) orderIdx = 0;
    if (trackingIdx < 0) trackingIdx = courierIdx >= 0 ? 2 : 1;
  }

  const rows: ParsedTrackingRow[] = [];
  let matchedCount = 0;
  let unmatchedCount = 0;
  let invalidCount = 0;

  for (let i = startLine; i < lines.length; i += 1) {
    const cells = parseCsvLine(lines[i]);
    const rawOrderId = (cells[orderIdx] || '').trim();
    const courier = (courierIdx >= 0 ? cells[courierIdx] : '') || '';
    const trackingNumber = (cells[trackingIdx] || '').trim().slice(0, 80);
    const rawUrl = (urlIdx >= 0 ? cells[urlIdx] : '') || '';
    const trackingUrl = sanitizeHttpsUrl(rawUrl);

    if (!rawOrderId || !trackingNumber) {
      invalidCount += 1;
      rows.push({
        lineNumber: i + 1,
        rawOrderId: rawOrderId || '—',
        matchedOrderId: null,
        courier,
        trackingNumber,
        trackingUrl,
        status: 'invalid',
        reason: !rawOrderId ? 'Missing order ID' : 'Missing tracking number',
      });
      continue;
    }

    const match =
      orderIndex.get(rawOrderId.toLowerCase()) ||
      orderIndex.get(rawOrderId.replace(/^#/, '').toLowerCase());

    if (!match) {
      unmatchedCount += 1;
      rows.push({
        lineNumber: i + 1,
        rawOrderId,
        matchedOrderId: null,
        courier,
        trackingNumber,
        trackingUrl,
        status: 'unmatched',
        reason: 'Order not found in portal',
      });
      continue;
    }

    if (match.status === 'Cancelled' || match.status === 'Returned') {
      invalidCount += 1;
      rows.push({
        lineNumber: i + 1,
        rawOrderId,
        matchedOrderId: match.id,
        courier: courier || match.courier,
        trackingNumber,
        trackingUrl,
        status: 'invalid',
        reason: `Order is ${match.status}`,
      });
      continue;
    }

    matchedCount += 1;
    rows.push({
      lineNumber: i + 1,
      rawOrderId,
      matchedOrderId: match.id,
      courier: courier || match.courier,
      trackingNumber,
      trackingUrl,
      status: 'matched',
      reason: rawUrl && !trackingUrl ? 'Ignored non-HTTPS tracking URL' : undefined,
    });
  }

  return { rows, matchedCount, unmatchedCount, invalidCount };
}

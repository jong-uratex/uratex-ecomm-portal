export const WORKSPACE_ROW_ID = 'primary';
export const ORDER_CHUNK_PREFIX = 'orders_chunk_';
export const INVENTORY_CHUNK_PREFIX = 'inventory_chunk_';
export const DEFAULT_MAX_CHUNK_BYTES = 350_000;
export const DEFAULT_MAX_ITEMS_PER_CHUNK = 250;
export const MAX_ORDER_CHUNKS = 150;
export const MAX_INVENTORY_CHUNKS = 100;
export const INLINE_ORDER_BYTES_THRESHOLD = 100_000;
export const INLINE_INVENTORY_BYTES_THRESHOLD = 100_000;

/**
 * Splits an array of JSON-serializable records into serialized JSON array strings
 * guaranteed not to exceed `maxBytes` (unless a single item alone exceeds it).
 */
export function chunkRecordsByJsonBytes(
  items: unknown[],
  options?: { maxBytes?: number; maxItems?: number; maxChunks?: number }
): { chunks: string[]; savedCount: number; truncated: boolean } {
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_CHUNK_BYTES;
  const maxItems = options?.maxItems ?? DEFAULT_MAX_ITEMS_PER_CHUNK;
  const maxChunks = options?.maxChunks ?? 150;

  const chunks: string[] = [];
  let current: unknown[] = [];
  let currentBytes = 2; // "[]"
  let savedCount = 0;
  let truncated = false;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const itemJson = JSON.stringify(item);
    const itemBytes = itemJson.length + (current.length > 0 ? 1 : 0);

    const wouldExceed =
      current.length > 0 && (currentBytes + itemBytes > maxBytes || current.length >= maxItems);

    if (wouldExceed) {
      chunks.push(JSON.stringify(current));
      if (chunks.length >= maxChunks) {
        truncated = true;
        break;
      }
      current = [];
      currentBytes = 2;
    }

    current.push(item);
    currentBytes += itemJson.length + (current.length > 1 ? 1 : 0);
    savedCount += 1;
  }

  if (current.length > 0 && chunks.length < maxChunks) {
    chunks.push(JSON.stringify(current));
  } else if (current.length > 0 && chunks.length >= maxChunks) {
    truncated = true;
  }

  return { chunks, savedCount, truncated };
}

/**
 * Extracts ordered records from chunk rows returned by `workspace_snapshots`.
 */
export function mergeChunkRows(
  rows: Array<{ id: string; state_json: string }>,
  prefix: string
): unknown[] {
  const ordered = rows
    .filter((r) => typeof r.id === 'string' && r.id.startsWith(prefix))
    .map((r) => ({
      idx: Number(r.id.slice(prefix.length)),
      json: r.state_json,
    }))
    .filter((r) => Number.isFinite(r.idx) && r.idx >= 0)
    .sort((a, b) => a.idx - b.idx);

  const merged: unknown[] = [];
  for (const chunk of ordered) {
    const parsed = JSON.parse(chunk.json) as unknown;
    if (Array.isArray(parsed)) {
      merged.push(...parsed);
    }
  }
  return merged;
}

/**
 * Returns chunk row IDs whose numeric index is >= `keepCount` or invalid.
 */
export function findStaleChunkIds(
  rows: Array<{ id: string }>,
  prefix: string,
  keepCount: number
): string[] {
  const stale: string[] = [];
  for (const row of rows) {
    if (typeof row.id !== 'string' || !row.id.startsWith(prefix)) continue;
    const idx = Number(row.id.slice(prefix.length));
    if (!Number.isFinite(idx) || idx < 0 || idx >= keepCount) {
      stale.push(row.id);
    }
  }
  return stale;
}

import { requireAuth } from '../../../../_shared/auth';
import {
  CfPagesContext,
  jsonResponse,
  resolveShopifyConfig,
  SAFE_ORDER_ID_REGEX,
  sanitizeRefundBody,
  shopifyRequest,
} from '../../../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'orders:refund');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  const rawParam = context.params.orderId;
  const orderId = (Array.isArray(rawParam) ? rawParam[0] : rawParam || '').trim();

  if (!SAFE_ORDER_ID_REGEX.test(orderId)) {
    return jsonResponse({ error: 'Invalid order ID format.' }, 400);
  }

  let rawBody: unknown = {};
  try {
    rawBody = await context.request.json();
  } catch {
    rawBody = {};
  }

  const refund = sanitizeRefundBody(rawBody);
  if (refund.amountPhp <= 0) {
    return jsonResponse({ error: 'Refund amount must be greater than zero.' }, 400);
  }

  if (!config.hasToken) {
    return jsonResponse({
      live: false,
      refunded: true,
      orderId,
      amountPhp: refund.amountPhp,
      reason: refund.reason,
      restock: refund.restock,
      message: `Refund of ₱${refund.amountPhp.toLocaleString('en-PH')} recorded in workspace.`,
    });
  }

  const res = await shopifyRequest(config, `/orders/${encodeURIComponent(orderId)}/refunds.json`, {
    method: 'POST',
    body: JSON.stringify({
      refund: {
        currency: 'PHP',
        notify: refund.notifyCustomer,
        note: refund.reason,
        shipping: { full_refund: false, amount: 0 },
        transactions: [
          {
            kind: 'refund',
            amount: refund.amountPhp.toFixed(2),
            currency: 'PHP',
          },
        ],
      },
    }),
  });

  if (!res.ok) {
    return jsonResponse(
      { live: false, error: res.error || 'Shopify refund request failed.' },
      502
    );
  }

  return jsonResponse({
    live: true,
    refunded: true,
    orderId,
    amountPhp: refund.amountPhp,
    reason: refund.reason,
    restock: refund.restock,
    message: `Refund of ₱${refund.amountPhp.toLocaleString('en-PH')} processed on Shopify.`,
  });
};

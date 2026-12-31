import { requireAuth } from '../../_shared/auth';
import {
  CfPagesContext,
  hasReadAllOrdersScope,
  jsonResponse,
  resolveShopifyConfig,
  shopifyRequest,
} from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext) => {
  const auth = await requireAuth(context, 'workspace:read');
  if (!auth.ok) return auth.response;
  const config = await resolveShopifyConfig(context.env);
  if (!config.hasToken) {
    return jsonResponse({
      configured: false,
      connected: false,
      mode: 'local-workspace',
      storeDomain: config.storeDomain,
      apiVersion: config.apiVersion,
      webhookSecretConfigured: Boolean(config.webhookSecret),
      hasReadAllOrdersScope: null,
      tokenScope: '',
      message:
        'No Shopify Admin API access token is stored yet. Generate one in Settings after installing the app on your store (or set SHOPIFY_ADMIN_ACCESS_TOKEN in Cloudflare Secrets).',
    });
  }

  const result = await shopifyRequest(config, '/shop.json');
  if (!result.ok) {
    return jsonResponse(
      {
        configured: true,
        connected: false,
        mode: 'error',
        storeDomain: config.storeDomain,
        apiVersion: config.apiVersion,
        webhookSecretConfigured: Boolean(config.webhookSecret),
        hasReadAllOrdersScope: hasReadAllOrdersScope(config.tokenScope),
        tokenScope: config.tokenScope || '',
        message: result.error || 'Unable to verify Shopify Admin API connection.',
      },
      result.status >= 400 && result.status < 600 ? 502 : 500
    );
  }

  const shopData = (result.data as { shop?: Record<string, unknown> })?.shop || {};
  return jsonResponse({
    configured: true,
    connected: true,
    mode: 'live',
    storeDomain: config.storeDomain,
    apiVersion: config.apiVersion,
    webhookSecretConfigured: Boolean(config.webhookSecret),
    hasReadAllOrdersScope: hasReadAllOrdersScope(config.tokenScope),
    tokenScope: config.tokenScope || '',
    shopName: String(shopData.name || 'Uratex Philippines'),
    currency: String(shopData.currency || 'PHP'),
    timezone: String(shopData.iana_timezone || 'Asia/Manila'),
    message: 'Connected to live Shopify Admin API.',
  });
};

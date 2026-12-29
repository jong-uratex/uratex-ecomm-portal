import { jsonResponse } from '../_shared/shopify';

export const onRequestGet = () => {
  return jsonResponse({
    status: 'ok',
    runtime: 'cloudflare-pages',
    timestamp: new Date().toISOString(),
  });
};

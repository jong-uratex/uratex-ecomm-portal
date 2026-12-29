import { AuthEnv, deleteSessionD1, extractBearerToken } from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestPost = async (context: CfPagesContext<AuthEnv>) => {
  const token = extractBearerToken(context.request);
  if (token && context.env.DB) {
    try {
      await deleteSessionD1(context.env.DB, token);
    } catch {
      // Proceed cleanly even if session already removed
    }
  }
  return jsonResponse({ signedOut: true });
};

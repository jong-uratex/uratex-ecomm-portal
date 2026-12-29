import { AuthEnv, requireAuth } from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context);
  if (!auth.ok) return auth.response;

  return jsonResponse({
    user: auth.user,
    permissions: auth.user.permissions,
  });
};

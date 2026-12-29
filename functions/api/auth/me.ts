import { AuthEnv, requireAuth, ROLE_PERMISSIONS } from '../../_shared/auth';
import { CfPagesContext, jsonResponse } from '../../_shared/shopify';

export const onRequestGet = async (context: CfPagesContext<AuthEnv>) => {
  const auth = await requireAuth(context);
  if (!auth.ok) return auth.response;

  return jsonResponse({
    user: auth.user,
    permissions: ROLE_PERMISSIONS[auth.user.role],
  });
};

import { AuthSessionResponse, AuthUser, RbacConfig, RbacRoleDefinition, UserRole } from '../types/portal';

// Strictly held in JS memory only (never localStorage or sessionStorage).
let inMemoryToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token && token.trim() ? token.trim() : null;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401 && inMemoryToken && onUnauthorizedHandler) {
    const urlStr = typeof input === 'string' ? input : input.toString();
    if (!urlStr.includes('/api/auth/login') && !urlStr.includes('/api/auth/change-password')) {
      onUnauthorizedHandler();
    }
  }
  return response;
}

async function readJson<T>(res: Response): Promise<T | null> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loginWithPassword(email: string, password: string): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await readJson<AuthSessionResponse & { error?: string }>(res);
  if (!data) {
    throw new Error('Unable to reach the authentication server. Ensure backend routes are running.');
  }
  if (!res.ok || data.error || !data.token || !data.user) {
    throw new Error(data.error || 'Invalid email address or password.');
  }
  setAuthToken(data.token);
  return {
    token: data.token,
    expiresAt: data.expiresAt,
    user: data.user,
    permissions: data.permissions,
  };
}

export async function logoutSession(): Promise<void> {
  try {
    if (inMemoryToken) {
      await authFetch('/api/auth/logout', { method: 'POST' });
    }
  } finally {
    setAuthToken(null);
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  if (!inMemoryToken) return null;
  const res = await authFetch('/api/auth/me');
  if (!res.ok) return null;
  const data = await readJson<{ user?: AuthUser }>(res);
  return data?.user || null;
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ message: string }> {
  const res = await authFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await readJson<{ updated?: boolean; message?: string; error?: string }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Unable to update your password.');
  }
  return { message: data?.message || 'Password updated.' };
}

export async function updateOwnProfile(payload: {
  fullName: string;
  email: string;
}): Promise<{ user: AuthUser; message: string }> {
  const res = await authFetch('/api/auth/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ updated?: boolean; user?: AuthUser; message?: string; error?: string }>(
    res
  );
  if (!res.ok || data?.error || !data?.user) {
    throw new Error(data?.error || 'Unable to update your account details.');
  }
  return { user: data.user, message: data.message || 'Account details updated.' };
}

export async function fetchRbacConfig(): Promise<RbacConfig> {
  const res = await authFetch('/api/roles');
  const data = await readJson<{ config?: RbacConfig; error?: string }>(res);
  if (!res.ok || data?.error || !data?.config) {
    throw new Error(data?.error || 'Failed to load RBAC role configuration.');
  }
  return data.config;
}

export async function saveRbacConfig(
  roles: RbacRoleDefinition[]
): Promise<{ config: RbacConfig; message: string }> {
  const res = await authFetch('/api/roles', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roles }),
  });
  const data = await readJson<{ config?: RbacConfig; message?: string; error?: string }>(res);
  if (!res.ok || data?.error || !data?.config) {
    throw new Error(data?.error || 'Failed to save RBAC role configuration.');
  }
  return {
    config: data.config,
    message: data.message || 'RBAC roles and permissions saved.',
  };
}

export async function fetchUsers(): Promise<AuthUser[]> {
  const res = await authFetch('/api/users');
  const data = await readJson<{ users?: AuthUser[]; error?: string }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Failed to load portal users.');
  }
  return Array.isArray(data?.users) ? data.users : [];
}

export async function createPortalUser(payload: {
  email: string;
  fullName: string;
  role: UserRole;
  roleId?: string;
  password: string;
}): Promise<{ user: AuthUser; message: string }> {
  const res = await authFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ user?: AuthUser; message?: string; error?: string }>(res);
  if (!res.ok || !data?.user || data.error) {
    throw new Error(data?.error || 'Failed to create user account.');
  }
  return { user: data.user, message: data.message || 'User account created.' };
}

export async function updatePortalUser(
  userId: string,
  payload: {
    fullName?: string;
    role?: UserRole;
    roleId?: string;
    isActive?: boolean;
    password?: string;
  }
): Promise<{ user: AuthUser; message: string }> {
  const res = await authFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ user?: AuthUser; message?: string; error?: string }>(res);
  if (!res.ok || !data?.user || data.error) {
    throw new Error(data?.error || 'Failed to update user account.');
  }
  return { user: data.user, message: data.message || 'User updated.' };
}

export async function deletePortalUser(userId: string): Promise<{ message: string }> {
  const res = await authFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
  const data = await readJson<{ deleted?: boolean; message?: string; error?: string }>(res);
  if (!res.ok || data?.error) {
    throw new Error(data?.error || 'Failed to delete user account.');
  }
  return { message: data?.message || 'User deleted.' };
}

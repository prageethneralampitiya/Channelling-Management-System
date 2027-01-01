const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
export const WS_BASE = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('cms_token');
}

export function setAuthSession(token: string, user: unknown) {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('cms_active_tenant_id');
  localStorage.setItem('cms_token', token);
  localStorage.setItem('cms_user', JSON.stringify(user));
}

export function getActiveTenantId(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('cms_active_tenant_id');
}

export function setActiveTenantId(tenantId: string | null) {
  if (typeof window === 'undefined') return;
  if (tenantId) {
    localStorage.setItem('cms_active_tenant_id', tenantId);
  } else {
    localStorage.removeItem('cms_active_tenant_id');
  }
}

export function clearAuthSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('cms_token');
  localStorage.removeItem('cms_user');
  localStorage.removeItem('cms_active_tenant_id');
}

export function getStoredUser<T = any>(): T | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('cms_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function logoutSession(): Promise<void> {
  const token = getToken();
  // Clear local session IMMEDIATELY before the network request so an in-flight
  // logout response can NEVER wipe out a subsequent fast re-login!
  clearAuthSession();
  if (!token) return;
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: `Bearer ${token}` },
      keepalive: true,
    });
  } catch {
    // Best-effort server revocation
  }
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> {
  const token = getToken();
  const activeTenantId = getActiveTenantId();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (activeTenantId) {
    headers['x-tenant-id'] = activeTenantId;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  if (
    res.status === 401 &&
    !isRetry &&
    path !== '/auth/login' &&
    path !== '/auth/refresh' &&
    path !== '/auth/logout'
  ) {
    try {
      const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      });
      if (refreshRes.ok) {
        const refreshed = await refreshRes.json();
        if (refreshed?.accessToken && refreshed?.user) {
          setAuthSession(refreshed.accessToken, refreshed.user);
          return apiFetch<T>(path, options, true);
        }
      }
    } catch {
      // Fall through to clearing session
    }
    if (getToken() === token) {
      clearAuthSession();
    }
  }

  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login' && getToken() === token) {
      clearAuthSession();
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || `Request failed (${res.status})`);
  }

  return res.json();
}


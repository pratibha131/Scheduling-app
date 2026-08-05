export const API_ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN || 'http://localhost:4000/api';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly payload: unknown) {
    super(typeof payload === 'object' && payload && 'message' in payload ? String((payload as { message: unknown }).message) : 'Request failed');
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_ORIGIN}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
  });
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => undefined);
  if (!response.ok) throw new ApiError(response.status, payload);
  return payload as T;
}

export const microsoftLogin = () => { window.location.assign(`${API_ORIGIN}/auth/microsoft/login`); };
export const devLogin = () => { window.location.assign(`${API_ORIGIN}/auth/dev-login`); };


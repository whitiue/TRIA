import type { User } from '../types';

export type AppMode = 'desktop' | 'web';

const TOKEN_KEY = 'tria:auth_token';
const USER_KEY = 'tria:auth_user';
const MODE_KEY = 'tria:app_mode';

function safeGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Ignorar en entornos sin almacenamiento
  }
}

function safeRemove(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Ignorar en entornos sin almacenamiento
  }
}

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    safeGet(window.sessionStorage, TOKEN_KEY) ?? safeGet(window.localStorage, TOKEN_KEY)
  );
}

export function getAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function saveAuthSession(token: string, user: User, mode: AppMode): void {
  if (typeof window === 'undefined') return;
  clearAuthSession();
  const target = mode === 'desktop' ? window.localStorage : window.sessionStorage;
  safeSet(target, TOKEN_KEY, token);
  safeSet(target, USER_KEY, JSON.stringify(user));
  safeSet(window.localStorage, MODE_KEY, mode);
}

export function readStoredSession(): {
  token: string;
  user: User;
  mode: AppMode;
} | null {
  if (typeof window === 'undefined') return null;
  const sessionToken = safeGet(window.sessionStorage, TOKEN_KEY);
  const localToken = safeGet(window.localStorage, TOKEN_KEY);
  const token = sessionToken ?? localToken;
  if (!token) return null;

  const rawUser = sessionToken
    ? safeGet(window.sessionStorage, USER_KEY)
    : safeGet(window.localStorage, USER_KEY);
  if (!rawUser) return null;

  try {
    const user = JSON.parse(rawUser) as User;
    const mode: AppMode = sessionToken ? 'web' : 'desktop';
    return { token, user, mode };
  } catch {
    return null;
  }
}

export function clearAuthSession(): void {
  if (typeof window === 'undefined') return;
  safeRemove(window.localStorage, TOKEN_KEY);
  safeRemove(window.localStorage, USER_KEY);
  safeRemove(window.sessionStorage, TOKEN_KEY);
  safeRemove(window.sessionStorage, USER_KEY);
}

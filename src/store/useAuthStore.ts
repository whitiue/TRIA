import { create } from 'zustand';
import { authService } from '../services';
import type { AppMode } from '../services/authToken';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  appMode: AppMode;
  initialized: boolean;
  hydrateSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  appMode: 'desktop',
  initialized: !authService.hydrateSession,

  hydrateSession: async () => {
    if (get().initialized || !authService.hydrateSession) {
      set({ initialized: true });
      return;
    }
    try {
      const { user, appMode } = await authService.hydrateSession();
      set({ user, appMode, initialized: true });
    } catch {
      set({ user: null, initialized: true });
    }
  },

  login: async (email, password) => {
    const user = await authService.login(email, password);
    set({ user, initialized: true });
  },

  logout: async () => {
    await authService.logout();
    set({ user: null });
  },
}));

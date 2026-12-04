import { create } from 'zustand';
import { authService } from '../services';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  login: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,

  login: async (email, username, password) => {
    const user = await authService.login(email, username, password);
    set({ user });
  },

  logout: async () => {
    await authService.logout();
    set({ user: null });
  },
}));

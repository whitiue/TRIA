import { create } from 'zustand';
import atendidoSound from '../assets/atendido.mp3';
import { alertsService } from '../services';
import type { Alert } from '../types';

let atendidoAudio: HTMLAudioElement | null = null;

function playAttendedSound(): void {
  if (typeof Audio === 'undefined') return;
  try {
    if (!atendidoAudio) {
      atendidoAudio = new Audio(atendidoSound);
    }
    atendidoAudio.pause();
    atendidoAudio.currentTime = 0;
    Promise.resolve(atendidoAudio.play()).catch(() => {
      // Ignorar bloqueo de autoplay o entornos sin soporte de audio
    });
  } catch {
    // Ignorar en entornos de prueba (jsdom) donde Audio.play no está implementado
  }
}

interface AlertsState {
  alerts: Alert[];
  loading: boolean;
  activeLineId: string | null;
  latestAlertId: string | null;
  setActiveLineId: (lineId: string | null) => void;
  fetchAlerts: (lineId?: string) => Promise<void>;
  addIncomingAlert: (alert: Alert) => void;
  markAsAttended: (alertId: string) => Promise<void>;
}

export const useAlertsStore = create<AlertsState>((set) => ({
  alerts: [],
  loading: false,
  activeLineId: null,
  latestAlertId: null,

  setActiveLineId: (lineId) => set({ activeLineId: lineId }),

  fetchAlerts: async (lineId) => {
    set({ loading: true });
    try {
      const alerts = await alertsService.getAlerts(lineId);
      set({ alerts, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  addIncomingAlert: (alert) =>
    set((state) => {
      if (state.alerts.some((a) => a.id === alert.id)) {
        return state;
      }
      return {
        alerts: [alert, ...state.alerts],
        latestAlertId: alert.id,
      };
    }),

  markAsAttended: async (alertId) => {
    const updated = await alertsService.markAsAttended(alertId);
    playAttendedSound();
    set((state) => ({
      alerts: state.alerts.map((a) => (a.id === alertId ? updated : a)),
    }));
  },
}));

import { env } from '../config/env';
import type {
  AlertsService,
  AuthService,
  ConfigService,
  LinesService,
  MetricsService,
  StopsService,
  StreamService,
} from './types';

function notImplemented(method: string): never {
  throw new Error(`No implementado (${method}): conectar backend FastAPI/WebSocket.`);
}

// TODO: Conectar con el backend local en Python + FastAPI (sidecar de Tauri)
export const realAuthService: AuthService = {
  async login() {
    return notImplemented('AuthService.login');
  },
  async logout() {
    return notImplemented('AuthService.logout');
  },
};

// TODO: Consultar líneas configuradas desde FastAPI / SQLite local
export const realLinesService: LinesService = {
  async getLines() {
    return notImplemented('LinesService.getLines');
  },
  async getLine() {
    return notImplemented('LinesService.getLine');
  },
};

// Obtener endpoint de video MJPEG desde la URL directa o el backend FastAPI
export const realStreamService: StreamService = {
  async getStreamUrl(lineId: string) {
    if (lineId === '1' && env.cameraStreamUrl) {
      return env.cameraStreamUrl;
    }

    const response = await fetch(
      `${env.apiBaseUrl}/lines/${encodeURIComponent(lineId)}/stream-url`
    );
    if (!response.ok) {
      throw new Error(`Error al obtener stream (${response.status})`);
    }

    const data = (await response.json()) as { streamUrl?: string | null };
    if (!data.streamUrl) return null;

    return data.streamUrl.startsWith('/')
      ? `${env.apiBaseUrl}${data.streamUrl}`
      : data.streamUrl;
  },
};

// TODO: Consultar historial en SQLite, marcar atención (PATCH /alerts/:id/attend) y suscribirse vía WebSocket
export const realAlertsService: AlertsService = {
  async getAlerts() {
    return notImplemented('AlertsService.getAlerts');
  },
  async markAsAttended() {
    return notImplemented('AlertsService.markAsAttended');
  },
  subscribe() {
    return notImplemented('AlertsService.subscribe');
  },
};

// TODO: Persistir y consultar configuración de línea en SQLite vía FastAPI (GET/PUT /lines/:id/config)
export const realConfigService: ConfigService = {
  async getConfig() {
    return notImplemented('ConfigService.getConfig');
  },
  async saveConfig() {
    return notImplemented('ConfigService.saveConfig');
  },
};

// TODO: Consultar registros de botellas desde SQLite (GET /lines/:id/bottles) y calcular o recibir métricas
export const realMetricsService: MetricsService = {
  async getPresetRange() {
    return notImplemented('MetricsService.getPresetRange');
  },
  async getMetrics() {
    return notImplemented('MetricsService.getMetrics');
  },
};

// TODO: Consultar paros detectados desde SQLite / backend FastAPI (GET /lines/:id/stops)
export const realStopsService: StopsService = {
  async getStops() {
    return notImplemented('StopsService.getStops');
  },
};

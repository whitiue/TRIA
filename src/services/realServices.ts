import { env } from '../config/env';
import { calculateStops, computeMetrics, resolvePresetRange } from '../lib/metrics';
import type {
  Alert,
  AnalysisRange,
  AnalysisRangePreset,
  BottleDetectionEvent,
  BottleRecord,
  DetectorImportResponse,
  DetectorMetaResponse,
  DetectorStorageStatus,
  DetectorThresholdResponse,
  DevModeLockPayload,
  DevModeStatus,
  DiscoveredCamera,
  LineConfig,
  Metrics,
  PresenceConfigPayload,
  ProductionLine,
  Stop,
  StorageStatus,
  User,
  WifiConnectResult,
  WifiNetworkInfo,
} from '../types';
import {
  type AppMode,
  clearAuthSession,
  getAuthHeaders,
  getAuthToken,
  readStoredSession,
  saveAuthSession,
} from './authToken';
import type {
  AlertsService,
  AuthService,
  ConfigService,
  LineCameraUpdatePayload,
  LinesService,
  MetricsService,
  StopsService,
  StreamService,
  SystemService,
} from './types';

interface LoginApiResponse {
  access_token: string;
  token_type: string;
  app_mode: AppMode;
  user: User;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const authHeaders = getAuthHeaders();
  for (const [k, v] of Object.entries(authHeaders)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${env.apiBaseUrl}${path}`, {
    ...init,
    headers,
  });

  if (response.status === 401) {
    clearAuthSession();
  }

  if (!response.ok) {
    let detail = `Error HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { detail?: string };
      if (payload?.detail) detail = payload.detail;
    } catch {
      // Sin cuerpo JSON
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

function withTokenQuery(url: string): string {
  const token = getAuthToken();
  if (!token) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}token=${encodeURIComponent(token)}`;
}

function normalizeAlertSnapshot(alert: Alert): Alert {
  if (!alert.snapshotUrl) return alert;
  if (alert.snapshotUrl.startsWith('http')) return alert;
  return {
    ...alert,
    snapshotUrl: withTokenQuery(`${env.apiBaseUrl}${alert.snapshotUrl}`),
  };
}

interface WsEnvelope {
  type?: string;
  lineId?: string;
  data?: unknown;
}

interface LineSocketChannel {
  listeners: Set<(msg: WsEnvelope) => void>;
  socket: WebSocket | null;
  reconnectTimer: number | undefined;
  attempt: number;
  closed: boolean;
}

const lineChannels = new Map<string, LineSocketChannel>();

function subscribeLineSocket(
  lineId: string,
  onMessage: (msg: WsEnvelope) => void
): () => void {
  let channel = lineChannels.get(lineId);
  if (!channel) {
    channel = {
      listeners: new Set(),
      socket: null,
      reconnectTimer: undefined,
      attempt: 0,
      closed: false,
    };
    lineChannels.set(lineId, channel);

    const connect = () => {
      if (!channel || channel.closed) return;
      const baseWs = `${env.wsBaseUrl}/ws?line_id=${encodeURIComponent(lineId)}`;
      const token = getAuthToken();
      const wsUrl = token ? `${baseWs}&token=${encodeURIComponent(token)}` : baseWs;

      const socket = new WebSocket(wsUrl);
      channel.socket = socket;
      socket.onopen = () => {
        if (channel) channel.attempt = 0;
      };
      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as WsEnvelope;
          channel?.listeners.forEach((listener) => listener(msg));
        } catch {
          // Ignorar payloads malformados
        }
      };
      socket.onclose = () => {
        if (!channel || channel.closed) return;
        const delayMs = Math.min(10000, 1000 * Math.pow(2, channel.attempt++));
        channel.reconnectTimer = window.setTimeout(connect, delayMs);
      };
    };

    connect();
  }

  channel.listeners.add(onMessage);

  return () => {
    const active = lineChannels.get(lineId);
    if (!active) return;
    active.listeners.delete(onMessage);
    if (active.listeners.size === 0) {
      active.closed = true;
      window.clearTimeout(active.reconnectTimer);
      active.socket?.close();
      lineChannels.delete(lineId);
    }
  };
}

export const realAuthService: AuthService = {
  async login(email: string, password: string): Promise<User> {
    const data = await apiFetch<LoginApiResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    saveAuthSession(data.access_token, data.user, data.app_mode);
    return data.user;
  },

  async logout(): Promise<void> {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Cerrar sesión localmente incluso si el servidor no responde
    } finally {
      clearAuthSession();
    }
  },

  async hydrateSession(): Promise<{ user: User | null; appMode: AppMode }> {
    let appMode: AppMode = 'desktop';
    try {
      const modeRes = await apiFetch<{ app_mode: AppMode }>('/auth/mode');
      appMode = modeRes.app_mode;
    } catch {
      // En modo desktop offline usamos el almacenamiento local si existe
    }

    const stored = readStoredSession();
    if (!stored) {
      return { user: null, appMode };
    }

    if (appMode === 'web' && stored.mode === 'desktop') {
      // En web siempre exige sesión de navegador activa
      clearAuthSession();
      return { user: null, appMode };
    }

    try {
      const user = await apiFetch<User>('/auth/me');
      saveAuthSession(stored.token, user, appMode);
      return { user, appMode };
    } catch {
      if (appMode === 'desktop' && stored.mode === 'desktop') {
        return { user: stored.user, appMode };
      }
      clearAuthSession();
      return { user: null, appMode };
    }
  },
};

export const realLinesService: LinesService = {
  async getLines(): Promise<ProductionLine[]> {
    return apiFetch<ProductionLine[]>('/lines');
  },

  async getLine(id: string): Promise<ProductionLine | null> {
    try {
      return await apiFetch<ProductionLine>(`/lines/${encodeURIComponent(id)}`);
    } catch {
      return null;
    }
  },

  async toggleLineCamera(id: string, active?: boolean): Promise<ProductionLine[]> {
    return apiFetch<ProductionLine[]>(`/lines/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify(active === undefined ? {} : { active }),
    });
  },

  async updateLineCamera(
    id: string,
    payload: LineCameraUpdatePayload
  ): Promise<ProductionLine> {
    return apiFetch<ProductionLine>(`/lines/${encodeURIComponent(id)}/camera`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};

export const realStreamService: StreamService = {
  async getStreamUrl(lineId: string): Promise<string | null> {
    const data = await apiFetch<{ streamUrl?: string | null }>(
      `/lines/${encodeURIComponent(lineId)}/stream-url`
    );
    if (!data.streamUrl) return null;

    const fullUrl = data.streamUrl.startsWith('/')
      ? `${env.apiBaseUrl}${data.streamUrl}`
      : data.streamUrl;

    return withTokenQuery(fullUrl);
  },
};

export const realAlertsService: AlertsService = {
  async getAlerts(lineId?: string): Promise<Alert[]> {
    const query = lineId ? `?line_id=${encodeURIComponent(lineId)}` : '';
    const items = await apiFetch<Alert[]>(`/alerts${query}`);
    return items.map(normalizeAlertSnapshot);
  },

  async markAsAttended(alertId: string): Promise<Alert> {
    const updated = await apiFetch<Alert>(
      `/alerts/${encodeURIComponent(alertId)}/attend`,
      { method: 'PATCH' }
    );
    return normalizeAlertSnapshot(updated);
  },

  async simulateAlert(lineId: string): Promise<Alert> {
    const created = await apiFetch<Alert>(
      `/alerts/simulate?line_id=${encodeURIComponent(lineId)}`,
      { method: 'POST' }
    );
    return normalizeAlertSnapshot(created);
  },

  subscribe(lineId: string, callback: (alert: Alert) => void): () => void {
    return subscribeLineSocket(lineId, (msg) => {
      if (msg.type === 'alert_created' && msg.data) {
        callback(normalizeAlertSnapshot(msg.data as Alert));
      }
    });
  },
};

export const realConfigService: ConfigService = {
  async getConfig(lineId: string): Promise<LineConfig | null> {
    return apiFetch<LineConfig | null>(`/lines/${encodeURIComponent(lineId)}/config`);
  },

  async saveConfig(config: LineConfig): Promise<LineConfig> {
    return apiFetch<LineConfig>(`/lines/${encodeURIComponent(config.lineId)}/config`, {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  },
};

export const realMetricsService: MetricsService = {
  async getPresetRange(
    preset: AnalysisRangePreset,
    lineId: string
  ): Promise<AnalysisRange> {
    const config = await realConfigService.getConfig(lineId);
    return resolvePresetRange(preset, config, new Date());
  },

  async getMetrics(lineId: string, range: AnalysisRange): Promise<Metrics> {
    const params = new URLSearchParams({
      start: range.start,
      end: range.end,
    });
    const [records, alerts, config] = await Promise.all([
      apiFetch<BottleRecord[]>(
        `/lines/${encodeURIComponent(lineId)}/bottles?${params.toString()}`
      ),
      realAlertsService.getAlerts(lineId),
      realConfigService.getConfig(lineId),
    ]);

    return computeMetrics({
      records,
      alerts,
      config,
      range,
      now: new Date(),
    });
  },
};

export const realStopsService: StopsService = {
  async getStops(lineId: string, range: AnalysisRange): Promise<Stop[]> {
    const params = new URLSearchParams({
      start: range.start,
      end: range.end,
    });
    const [records, config] = await Promise.all([
      apiFetch<BottleRecord[]>(
        `/lines/${encodeURIComponent(lineId)}/bottles?${params.toString()}`
      ),
      realConfigService.getConfig(lineId),
    ]);

    return calculateStops(
      records,
      config,
      new Date(range.start),
      new Date(range.end),
      new Date()
    );
  },
};

export const realSystemService: SystemService = {
  async getPresenceConfig(): Promise<PresenceConfigPayload | null> {
    try {
      return await apiFetch<PresenceConfigPayload>('/presence/config');
    } catch {
      return null;
    }
  },

  async savePresenceConfig(
    payload: Partial<PresenceConfigPayload>
  ): Promise<PresenceConfigPayload | null> {
    const body: Record<string, unknown> = {};
    if (payload.roi) body.roi = payload.roi;
    if (payload.presence_detector) {
      Object.assign(body, payload.presence_detector);
    }
    return apiFetch<PresenceConfigPayload>('/presence/config', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  async getStorageStatus(): Promise<StorageStatus | null> {
    try {
      return await apiFetch<StorageStatus>('/storage/status');
    } catch {
      return null;
    }
  },

  async cleanupStorage(): Promise<{ deleted: number; freed_bytes: number } | null> {
    return apiFetch<{ deleted: number; freed_bytes: number }>('/storage/cleanup', {
      method: 'POST',
    });
  },

  async discoverCameras(): Promise<DiscoveredCamera[]> {
    const res = await apiFetch<{ cameras: DiscoveredCamera[] }>('/camera/discover');
    return res.cameras ?? [];
  },

  async scanCameraWifi(host = '192.168.4.1'): Promise<WifiNetworkInfo[]> {
    const res = await apiFetch<{ networks: WifiNetworkInfo[] }>(
      `/camera/wifi/scan?host=${encodeURIComponent(host)}`
    );
    return res.networks ?? [];
  },

  async provisionCameraWifi(
    ssid: string,
    password: string,
    host = '192.168.4.1'
  ): Promise<WifiConnectResult> {
    return apiFetch<WifiConnectResult>('/camera/wifi/connect', {
      method: 'POST',
      body: JSON.stringify({ ssid, password, host }),
    });
  },

  async resetCameraWifi(host = '192.168.4.1'): Promise<{ ok: boolean }> {
    return apiFetch<{ ok: boolean }>(
      `/camera/wifi/reset?host=${encodeURIComponent(host)}`,
      { method: 'POST' }
    );
  },

  async getDetectorMeta(): Promise<DetectorMetaResponse | null> {
    try {
      return await apiFetch<DetectorMetaResponse>('/detector/meta');
    } catch {
      return null;
    }
  },

  async updateDetectorThreshold(
    threshold: number | null
  ): Promise<DetectorThresholdResponse> {
    return apiFetch<DetectorThresholdResponse>('/detector/threshold', {
      method: 'PUT',
      body: JSON.stringify({ threshold }),
    });
  },

  async getDevModeStatus(): Promise<DevModeStatus> {
    try {
      return await apiFetch<DevModeStatus>('/dev-mode/status');
    } catch {
      return { locked: false, has_pin: false };
    }
  },

  async updateDevModeLock(payload: DevModeLockPayload): Promise<DevModeStatus> {
    return apiFetch<DevModeStatus>('/dev-mode/lock', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async getDetectorStorage(): Promise<DetectorStorageStatus | null> {
    try {
      return await apiFetch<DetectorStorageStatus>('/detector/storage');
    } catch {
      return null;
    }
  },

  async reloadDetector(): Promise<DetectorStorageStatus> {
    return apiFetch<DetectorStorageStatus>('/detector/reload', {
      method: 'POST',
    });
  },

  async importDetectorFolder(
    files: File[],
    profile?: string
  ): Promise<DetectorImportResponse> {
    const formData = new FormData();
    if (profile) {
      formData.append('profile', profile);
    }
    for (const file of files) {
      formData.append('files', file, file.name);
    }
    return apiFetch<DetectorImportResponse>('/detector/import-folder', {
      method: 'POST',
      body: formData,
    });
  },

  subscribeBottleDetections(
    lineId: string,
    callback: (bottle: BottleDetectionEvent) => void
  ): () => void {
    return subscribeLineSocket(lineId, (msg) => {
      if (msg.type !== 'bottle_detected' || !msg.data) return;
      const raw = msg.data as Partial<BottleDetectionEvent>;
      callback({
        id: String(raw.id ?? ''),
        lineId: String(raw.lineId ?? lineId),
        timestamp: String(raw.timestamp ?? new Date().toISOString()),
        status: raw.status === 'defectuosa' ? 'defectuosa' : 'correcta',
        defectType: raw.defectType ?? null,
        score: typeof raw.score === 'number' ? raw.score : 0,
      });
    });
  },
};

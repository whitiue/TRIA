import { format } from 'date-fns';
import { env } from '../config/env';
import { calculateStops, computeMetrics, resolvePresetRange } from '../lib/metrics';
import {
  formatOperationTime,
  INITIAL_OPERATION_SECONDS,
  MOCK_DEFECT_TYPES,
  MOCK_LINES,
  MOCK_USER,
} from '../mocks/data';
import {
  DEFAULT_LINE_1_CONFIG,
  getMockProductionDataset,
} from '../mocks/productionData';
import type {
  Alert,
  AnalysisRange,
  AnalysisRangePreset,
  BottleDetectionEvent,
  DetectorImportResponse,
  DetectorStorageStatus,
  DetectorThresholdResponse,
  DevModeLockPayload,
  DevModeStatus,
  LineConfig,
  Metrics,
  ProductionLine,
  Stop,
  User,
} from '../types';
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

const CONFIG_STORAGE_PREFIX = 'tria:line-config:';

let alertsInitialized = false;
let mockAlertsStore: Alert[] = [];
let mockLinesStore: ProductionLine[] = MOCK_LINES.map((l) => ({
  ...l,
  isActive: l.id === '1',
  cameraMode: 'ap',
  cameraIp: l.id === '1' ? '192.168.4.1' : null,
  cameraUrl:
    l.id === '1'
      ? env.cameraStreamUrl || 'mock://linea-botellas'
      : l.id === '3'
        ? 'mock://linea-refrescos'
        : null,
  status: l.id === '1' ? 'activa' : 'inactiva',
}));
let elapsedMockSeconds = INITIAL_OPERATION_SECONDS;
let liveAlertCounter = 9000;
const alertSubscribers = new Map<string, Set<(alert: Alert) => void>>();
const bottleSubscribers = new Map<
  string,
  Set<(bottle: BottleDetectionEvent) => void>
>();
let mockCalibratedThreshold: number | null = null;
let mockDevModeLocked = false;
let mockDevModePin: string | null = null;
let mockDetectorStorage: DetectorStorageStatus = {
  data_dir: '%LOCALAPPDATA%\\TRIA',
  models_dir: '%LOCALAPPDATA%\\TRIA\\models',
  active_profile: 'default',
  detector_type: 'mock',
  active_detector_type: 'mock',
  fallback_active: false,
  warning: null,
  onnx_model_exists: false,
  classifier_model_exists: false,
  meta_exists: false,
  threshold: 0.5,
};

function ensureAlertsLoaded(): Alert[] {
  if (!alertsInitialized) {
    mockAlertsStore = [...getMockProductionDataset().alerts];
    alertsInitialized = true;
  }
  return mockAlertsStore;
}

function readConfigFromStorage(lineId: string): LineConfig | null {
  try {
    const raw = window.localStorage.getItem(`${CONFIG_STORAGE_PREFIX}${lineId}`);
    if (raw) {
      return JSON.parse(raw) as LineConfig;
    }
  } catch {
    // Ignorar errores de almacenamiento en entornos restringidos
  }
  if (lineId === '1') return { ...DEFAULT_LINE_1_CONFIG };
  if (lineId === '3') return { ...DEFAULT_LINE_1_CONFIG, lineId: '3' };
  return null;
}

export const mockAuthService: AuthService = {
  async login(email: string, _password: string): Promise<User> {
    return {
      ...MOCK_USER,
      role: 'admin',
      email: email.trim() || MOCK_USER.email,
    };
  },

  async logout(): Promise<void> {
    return;
  },
};

export const mockLinesService: LinesService = {
  async getLines(): Promise<ProductionLine[]> {
    return mockLinesStore.map((l) => ({ ...l }));
  },

  async getLine(id: string): Promise<ProductionLine | null> {
    const found = mockLinesStore.find((line) => line.id === id);
    return found ? { ...found } : null;
  },

  async toggleLineCamera(id: string, active?: boolean): Promise<ProductionLine[]> {
    const target = mockLinesStore.find((l) => l.id === id);
    if (!target) return mockLinesStore;
    const nextActive = active ?? !target.isActive;
    const targetUrl = target.cameraUrl?.trim().toLowerCase();

    mockLinesStore = mockLinesStore.map((line) => {
      if (line.id === id) {
        return {
          ...line,
          isActive: nextActive,
          status: nextActive ? 'activa' : 'inactiva',
        };
      }
      if (
        nextActive &&
        targetUrl &&
        line.isActive &&
        line.cameraUrl?.trim().toLowerCase() === targetUrl
      ) {
        return { ...line, isActive: false, status: 'inactiva' };
      }
      return line;
    });
    return mockLinesStore.map((l) => ({ ...l }));
  },

  async updateLineCamera(
    id: string,
    payload: LineCameraUpdatePayload
  ): Promise<ProductionLine> {
    const resolvedUrl =
      payload.cameraMode === 'ap'
        ? payload.cameraUrl || 'http://192.168.4.1:81/stream'
        : payload.cameraUrl ||
          (payload.cameraIp ? `http://${payload.cameraIp}:81/stream` : null);

    let updated: ProductionLine | null = null;
    mockLinesStore = mockLinesStore.map((line) => {
      if (line.id !== id) return line;
      updated = {
        ...line,
        cameraMode: payload.cameraMode,
        cameraIp:
          payload.cameraIp ?? (payload.cameraMode === 'ap' ? '192.168.4.1' : null),
        cameraUrl: resolvedUrl,
      };
      return updated;
    });
    if (!updated) throw new Error(`Línea ${id} no encontrada`);
    return updated;
  },
};

export const mockStreamService: StreamService = {
  async getStreamUrl(lineId: string): Promise<string | null> {
    const line = mockLinesStore.find((l) => l.id === lineId);
    if (!line || !line.isActive) return null;
    if (lineId === '1') {
      return env.cameraStreamUrl || line.cameraUrl || 'mock://linea-botellas';
    }
    return line.cameraUrl ?? null;
  },
};

export const mockConfigService: ConfigService = {
  async getConfig(lineId: string): Promise<LineConfig | null> {
    return readConfigFromStorage(lineId);
  },

  async saveConfig(config: LineConfig): Promise<LineConfig> {
    try {
      window.localStorage.setItem(
        `${CONFIG_STORAGE_PREFIX}${config.lineId}`,
        JSON.stringify(config)
      );
    } catch {
      // Ignorar errores de cuota/permisos
    }
    return { ...config };
  },
};

export const mockAlertsService: AlertsService = {
  async getAlerts(lineId?: string): Promise<Alert[]> {
    const all = ensureAlertsLoaded();
    if (!lineId) return [...all];
    return all.filter((alert) => alert.lineId === lineId);
  },

  async markAsAttended(alertId: string): Promise<Alert> {
    const all = ensureAlertsLoaded();
    const idx = all.findIndex((a) => a.id === alertId);
    if (idx === -1) {
      throw new Error(`Alerta no encontrada: ${alertId}`);
    }
    const updated: Alert = {
      ...all[idx],
      status: 'atendida',
      attendedAt: new Date().toISOString(),
    };
    mockAlertsStore = all.map((a) => (a.id === alertId ? updated : a));
    return updated;
  },

  subscribe(lineId: string, callback: (alert: Alert) => void): () => void {
    const listeners = alertSubscribers.get(lineId) ?? new Set();
    listeners.add(callback);
    alertSubscribers.set(lineId, listeners);

    return () => {
      listeners.delete(callback);
    };
  },

  async simulateAlert(lineId: string): Promise<Alert> {
    elapsedMockSeconds += 15;
    const defectType = MOCK_DEFECT_TYPES[liveAlertCounter % MOCK_DEFECT_TYPES.length];
    const now = new Date();
    const detected = new Date(now.getTime() - 2000);

    const newAlert: Alert = {
      id: `alt-sim-${liveAlertCounter++}`,
      lineId,
      type: defectType,
      bottleId: `bot-sim-${liveAlertCounter}`,
      detectedAt: detected.toISOString(),
      alertedAt: now.toISOString(),
      operationTime: formatOperationTime(elapsedMockSeconds),
      timestamp: format(now, 'HH:mm:ss'),
      status: 'nueva',
    };

    mockAlertsStore = [newAlert, ...ensureAlertsLoaded()];
    const bottleEvent: BottleDetectionEvent = {
      id: newAlert.bottleId,
      lineId,
      timestamp: detected.toISOString(),
      status: 'defectuosa',
      defectType,
      score: 0.91,
    };
    bottleSubscribers.get(lineId)?.forEach((cb) => cb(bottleEvent));
    alertSubscribers.get(lineId)?.forEach((cb) => cb(newAlert));
    return newAlert;
  },
};

export const mockMetricsService: MetricsService = {
  async getPresetRange(
    preset: AnalysisRangePreset,
    lineId: string
  ): Promise<AnalysisRange> {
    const { referenceNow } = getMockProductionDataset();
    const config = await mockConfigService.getConfig(lineId);
    return resolvePresetRange(preset, config, referenceNow);
  },

  async getMetrics(lineId: string, range: AnalysisRange): Promise<Metrics> {
    const { referenceNow, records } = getMockProductionDataset();
    const config = await mockConfigService.getConfig(lineId);
    const lineRecords = records.filter((r) => r.lineId === lineId);
    const lineAlerts = ensureAlertsLoaded().filter((a) => a.lineId === lineId);

    return computeMetrics({
      records: lineRecords,
      alerts: lineAlerts,
      config,
      range,
      now: referenceNow,
    });
  },
};

export const mockStopsService: StopsService = {
  async getStops(lineId: string, range: AnalysisRange): Promise<Stop[]> {
    const { referenceNow, records } = getMockProductionDataset();
    const config = await mockConfigService.getConfig(lineId);
    const lineRecords = records.filter((r) => r.lineId === lineId);

    return calculateStops(
      lineRecords,
      config,
      new Date(range.start),
      new Date(range.end),
      referenceNow
    );
  },
};

export const mockSystemService: SystemService = {
  async getPresenceConfig() {
    return null;
  },
  async savePresenceConfig() {
    return null;
  },
  async getStorageStatus() {
    return null;
  },
  async cleanupStorage() {
    return null;
  },
  async discoverCameras() {
    return [
      {
        ip: '192.168.1.50',
        host: 'tria-cam.local',
        mode: 'STA',
        ssid: 'Planta-WiFi',
        mdns: 'tria-cam.local',
        streamUrl: 'http://192.168.1.50:81/stream',
        healthUrl: 'http://192.168.1.50/health',
        ok: true,
      },
    ];
  },
  async scanCameraWifi() {
    return [
      { ssid: 'MiCasa-2.4G', rssi: -52, secure: true },
      { ssid: 'Planta-Produccion', rssi: -64, secure: true },
    ];
  },
  async provisionCameraWifi(ssid: string) {
    return {
      ok: true,
      mode: 'STA',
      ip: '192.168.1.50',
      mdns: 'tria-cam.local',
      ssid,
      stream_url: 'http://192.168.1.50:81/stream',
    };
  },
  async resetCameraWifi() {
    return { ok: true };
  },
  async getDetectorMeta() {
    return null;
  },
  async updateDetectorThreshold(
    threshold: number | null
  ): Promise<DetectorThresholdResponse> {
    mockCalibratedThreshold =
      threshold === null ? null : Math.round(threshold * 10000) / 10000;
    const resolved = mockCalibratedThreshold ?? 0.5;
    mockDetectorStorage = { ...mockDetectorStorage, threshold: resolved };
    return {
      ok: true,
      threshold: resolved,
      calibrated_threshold: mockCalibratedThreshold,
      suggested_threshold: 0.5,
      detector_type: mockDetectorStorage.detector_type,
      active_profile: mockDetectorStorage.active_profile,
    };
  },
  async getDevModeStatus(): Promise<DevModeStatus> {
    return {
      locked: mockDevModeLocked,
      has_pin: mockDevModePin !== null,
    };
  },
  async updateDevModeLock(payload: DevModeLockPayload): Promise<DevModeStatus> {
    const changingPin = payload.new_pin !== undefined || Boolean(payload.clear_pin);
    const unlocking = mockDevModeLocked && !payload.locked;
    if (mockDevModePin !== null && (unlocking || changingPin)) {
      if (payload.pin !== mockDevModePin) {
        throw new Error('PIN de Modo Dev incorrecto.');
      }
    }
    if (payload.clear_pin) {
      mockDevModePin = null;
    } else if (payload.new_pin !== undefined) {
      const cleaned = payload.new_pin.trim();
      if (cleaned.length < 4 || cleaned.length > 16) {
        throw new Error('El PIN debe tener entre 4 y 16 caracteres.');
      }
      mockDevModePin = cleaned;
    }
    mockDevModeLocked = Boolean(payload.locked);
    return {
      locked: mockDevModeLocked,
      has_pin: mockDevModePin !== null,
    };
  },
  async getDetectorStorage(): Promise<DetectorStorageStatus | null> {
    return { ...mockDetectorStorage };
  },
  async reloadDetector(): Promise<DetectorStorageStatus> {
    return { ...mockDetectorStorage };
  },
  async importDetectorFolder(
    files: File[],
    profile?: string
  ): Promise<DetectorImportResponse> {
    const allowed = new Set([
      'patchcore.onnx',
      'defect_classifier.onnx',
      'model_meta.json',
    ]);
    const imported = files
      .map((f) => f.name.toLowerCase())
      .filter((name) => allowed.has(name));
    if (imported.length === 0) {
      throw new Error(
        'No se encontraron archivos válidos de modelo (patchcore.onnx, defect_classifier.onnx o model_meta.json).'
      );
    }
    const targetProfile = profile?.trim() || 'default';
    mockDetectorStorage = {
      ...mockDetectorStorage,
      active_profile: targetProfile,
      detector_type: imported.includes('patchcore.onnx')
        ? 'onnx'
        : mockDetectorStorage.detector_type,
      active_detector_type: imported.includes('patchcore.onnx')
        ? 'onnx'
        : mockDetectorStorage.active_detector_type,
      onnx_model_exists:
        mockDetectorStorage.onnx_model_exists || imported.includes('patchcore.onnx'),
      classifier_model_exists:
        mockDetectorStorage.classifier_model_exists ||
        imported.includes('defect_classifier.onnx'),
      meta_exists:
        mockDetectorStorage.meta_exists || imported.includes('model_meta.json'),
      fallback_active: false,
      warning: null,
    };
    return {
      ok: true,
      imported_files: imported,
      profile: targetProfile,
      ...mockDetectorStorage,
    };
  },
  subscribeBottleDetections(
    lineId: string,
    callback: (bottle: BottleDetectionEvent) => void
  ): () => void {
    const listeners = bottleSubscribers.get(lineId) ?? new Set();
    listeners.add(callback);
    bottleSubscribers.set(lineId, listeners);
    return () => {
      listeners.delete(callback);
    };
  },
};

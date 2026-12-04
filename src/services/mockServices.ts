import { addDays, endOfDay, format, setHours, setMinutes, startOfDay } from 'date-fns';
import { env } from '../config/env';
import { calculateStops, computeMetrics, parseTimeToMinutes } from '../lib/metrics';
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
  LinesService,
  MetricsService,
  StopsService,
  StreamService,
} from './types';

const CONFIG_STORAGE_PREFIX = 'tria:line-config:';

let alertsInitialized = false;
let mockAlertsStore: Alert[] = [];
let elapsedMockSeconds = INITIAL_OPERATION_SECONDS;
let liveAlertCounter = 9000;
const alertSubscribers = new Map<string, Set<(alert: Alert) => void>>();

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
  async login(email: string, _username: string, _password: string): Promise<User> {
    return {
      ...MOCK_USER,
      email: email.trim() || MOCK_USER.email,
    };
  },

  async logout(): Promise<void> {
    return;
  },
};

export const mockLinesService: LinesService = {
  async getLines(): Promise<ProductionLine[]> {
    return [...MOCK_LINES];
  },

  async getLine(id: string): Promise<ProductionLine | null> {
    return MOCK_LINES.find((line) => line.id === id) ?? null;
  },
};

export const mockStreamService: StreamService = {
  async getStreamUrl(lineId: string): Promise<string | null> {
    if (lineId === '1') {
      return env.cameraStreamUrl || 'mock://linea-botellas';
    }
    if (lineId === '3') return 'mock://linea-refrescos';
    return null;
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
    // Solo se dispara cuando se detecta o simula una inconsistencia (sin intervalos aleatorios)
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

    if (preset === 'last_hour') {
      const start = new Date(referenceNow.getTime() - 3600_000);
      return {
        preset,
        start: start.toISOString(),
        end: referenceNow.toISOString(),
      };
    }

    if (preset === 'current_shift' && config && config.shifts.length > 0) {
      const shift = config.shifts[0];
      const startMin = parseTimeToMinutes(shift.startTime);
      const endMin = parseTimeToMinutes(shift.endTime);
      if (!Number.isNaN(startMin) && !Number.isNaN(endMin)) {
        const start = setMinutes(
          setHours(startOfDay(referenceNow), Math.floor(startMin / 60)),
          startMin % 60
        );
        const crossesMidnight = endMin <= startMin;
        const endBase = crossesMidnight
          ? addDays(startOfDay(referenceNow), 1)
          : startOfDay(referenceNow);
        const end = setMinutes(setHours(endBase, Math.floor(endMin / 60)), endMin % 60);
        return {
          preset,
          start: start.toISOString(),
          end: end.toISOString(),
        };
      }
    }

    if (preset === 'today') {
      return {
        preset,
        start: startOfDay(referenceNow).toISOString(),
        end: endOfDay(referenceNow).toISOString(),
      };
    }

    return {
      preset,
      start: startOfDay(referenceNow).toISOString(),
      end: referenceNow.toISOString(),
    };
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

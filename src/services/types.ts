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

export interface AuthService {
  login(email: string, username: string, password: string): Promise<User>;
  logout(): Promise<void>;
}

export interface LinesService {
  getLines(): Promise<ProductionLine[]>;
  getLine(id: string): Promise<ProductionLine | null>;
}

export interface StreamService {
  getStreamUrl(lineId: string): Promise<string | null>;
}

export interface AlertsService {
  getAlerts(lineId?: string): Promise<Alert[]>;
  markAsAttended(alertId: string): Promise<Alert>;
  subscribe(lineId: string, callback: (alert: Alert) => void): () => void;
  simulateAlert?(lineId: string): Promise<Alert>;
}

export interface ConfigService {
  getConfig(lineId: string): Promise<LineConfig | null>;
  saveConfig(config: LineConfig): Promise<LineConfig>;
}

export interface MetricsService {
  getPresetRange(preset: AnalysisRangePreset, lineId: string): Promise<AnalysisRange>;
  getMetrics(lineId: string, range: AnalysisRange): Promise<Metrics>;
}

export interface StopsService {
  getStops(lineId: string, range: AnalysisRange): Promise<Stop[]>;
}

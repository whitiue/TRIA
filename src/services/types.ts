import type {
  Alert,
  AnalysisRange,
  AnalysisRangePreset,
  BottleDetectionEvent,
  CameraMode,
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
import type { AppMode } from './authToken';

export interface LineCameraUpdatePayload {
  cameraMode: CameraMode;
  cameraIp?: string | null;
  cameraUrl?: string | null;
  cameraHealthUrl?: string | null;
}

export interface AuthService {
  login(email: string, password: string): Promise<User>;
  logout(): Promise<void>;
  hydrateSession?(): Promise<{ user: User | null; appMode: AppMode }>;
}

export interface LinesService {
  getLines(): Promise<ProductionLine[]>;
  getLine(id: string): Promise<ProductionLine | null>;
  toggleLineCamera?(id: string, active?: boolean): Promise<ProductionLine[]>;
  updateLineCamera?(
    id: string,
    payload: LineCameraUpdatePayload
  ): Promise<ProductionLine>;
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

export interface SystemService {
  getPresenceConfig(): Promise<PresenceConfigPayload | null>;
  savePresenceConfig(
    payload: Partial<PresenceConfigPayload>
  ): Promise<PresenceConfigPayload | null>;
  getStorageStatus(): Promise<StorageStatus | null>;
  cleanupStorage(): Promise<{ deleted: number; freed_bytes: number } | null>;
  discoverCameras(): Promise<DiscoveredCamera[]>;
  scanCameraWifi(host?: string): Promise<WifiNetworkInfo[]>;
  provisionCameraWifi(
    ssid: string,
    password: string,
    host?: string
  ): Promise<WifiConnectResult>;
  resetCameraWifi(host?: string): Promise<{ ok: boolean }>;
  getDetectorMeta(): Promise<DetectorMetaResponse | null>;
  updateDetectorThreshold(threshold: number | null): Promise<DetectorThresholdResponse>;
  getDevModeStatus(): Promise<DevModeStatus>;
  updateDevModeLock(payload: DevModeLockPayload): Promise<DevModeStatus>;
  getDetectorStorage(): Promise<DetectorStorageStatus | null>;
  reloadDetector(): Promise<DetectorStorageStatus>;
  importDetectorFolder(
    files: File[],
    profile?: string
  ): Promise<DetectorImportResponse>;
  subscribeBottleDetections(
    lineId: string,
    callback: (bottle: BottleDetectionEvent) => void
  ): () => void;
}

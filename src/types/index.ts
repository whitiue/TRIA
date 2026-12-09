export type BottleStatus = 'correcta' | 'defectuosa';

export interface BottleRecord {
  id: string;
  lineId: string;
  timestamp: string;
  status: BottleStatus;
  defectType?: string;
}

export type AlertStatus = 'nueva' | 'atendida';

export interface Alert {
  id: string;
  lineId: string;
  type: string;
  bottleId: string;
  detectedAt: string;
  alertedAt: string;
  attendedAt?: string;
  operationTime: string;
  timestamp: string;
  status: AlertStatus;
  snapshotUrl?: string;
}

export type CameraMode = 'ap' | 'router';
export type UserRole = 'admin' | 'supervisor' | 'operator';

export interface ProductionLine {
  id: string;
  name: string;
  product: string;
  status: 'activa' | 'inactiva';
  isActive?: boolean;
  cameraMode?: CameraMode;
  cameraIp?: string | null;
  cameraUrl?: string | null;
  cameraHealthUrl?: string | null;
  ownerId?: string | null;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role?: UserRole;
}

export interface Shift {
  id: string;
  name: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm (puede cruzar la medianoche)
  days: number[]; // 0 (Dom) - 6 (Sáb)
}

export interface EnabledMetricsConfig {
  oee: boolean;
  quality: boolean;
  waste: boolean;
  capacity: boolean;
  stops: boolean;
  times: boolean;
}

export const DEFAULT_ENABLED_METRICS: EnabledMetricsConfig = {
  oee: true,
  quality: true,
  waste: true,
  capacity: true,
  stops: true,
  times: true,
};

export interface LineConfig {
  lineId: string;
  nominalSpeedPerMin: number;
  costPerBottle: number;
  currency: 'MXN';
  shifts: Shift[];
  stopThresholdSeconds: number;
  enabledMetrics?: EnabledMetricsConfig;
}

export interface StorageStatus {
  freeMb: number;
  totalMb: number;
  minFreeDiskMb: number;
  lowDiskSpace: boolean;
  retentionDays: number;
  imagePolicy: string;
}

export interface PresenceConfigPayload {
  roi: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  presence_detector: {
    sensitivity: number;
    min_area_ratio: number;
    stability_seconds: number;
    stability_max_motion_ratio: number;
  };
}

export interface DiscoveredCamera {
  ip: string;
  host: string;
  mode: string;
  ssid: string;
  mdns: string;
  streamUrl: string;
  healthUrl: string;
  ok: boolean;
}

export interface WifiNetworkInfo {
  ssid: string;
  rssi: number;
  secure: boolean;
}

export interface WifiConnectResult {
  ok: boolean;
  mode?: string;
  ip?: string;
  mdns?: string;
  ssid?: string;
  stream_url?: string;
}

export interface Stop {
  id: string;
  lineId: string;
  startedAt: string;
  endedAt?: string;
  durationSeconds: number;
  ongoing: boolean;
}

export type AnalysisRangePreset = 'last_hour' | 'current_shift' | 'today' | 'custom';

export interface AnalysisRange {
  preset: AnalysisRangePreset;
  start: string;
  end: string;
}

export interface MissingConfigFlags {
  nominalSpeed: boolean;
  costPerBottle: boolean;
  shifts: boolean;
  stopThreshold: boolean;
}

export interface Metrics {
  range: AnalysisRange;
  scheduledMinutes: number;
  elapsedScheduledMinutes: number;
  totalBottles: number;
  goodBottles: number;
  defectiveBottles: number;
  capacity: {
    bottlesPerMin: number | null;
    bottlesPerHour: number | null;
    nominalPercent: number | null;
  };
  qualityPercent: number | null;
  waste: {
    defectiveCount: number;
    defectivePercent: number | null;
    costMxn: number | null;
  };
  times: {
    avgPaceSeconds: number | null;
    maxPaceSeconds: number | null;
    avgAlertLatencySeconds: number | null;
    maxAlertLatencySeconds: number | null;
    avgOperatorReactionSeconds: number | null;
    unattendedAlertsCount: number;
  };
  stops: {
    count: number;
    totalSeconds: number;
    longestSeconds: number | null;
    ongoingStop: Stop | null;
    items: Stop[];
  };
  oee: {
    availabilityPercent: number | null;
    performancePercent: number | null;
    qualityPercent: number | null;
    overallPercent: number | null;
  };
  charts: {
    productionByInterval: Array<{
      label: string;
      bottles: number;
      nominalTarget: number | null;
    }>;
    qualityOverTime: Array<{
      label: string;
      qualityPercent: number | null;
    }>;
    defectsByType: Array<{
      type: string;
      count: number;
    }>;
  };
  missingConfig: MissingConfigFlags;
}

export type BottleStatus = 'correcta' | 'defectuosa';

export interface BottleRecord {
  id: string;
  lineId: string;
  timestamp: string;
  status: BottleStatus;
  defectType?: string;
  score?: number;
}

export interface BottleDetectionEvent {
  id: string;
  lineId: string;
  timestamp: string;
  status: BottleStatus;
  defectType?: string | null;
  score: number;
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

export type DatasetCategoryKey =
  'good' | 'mal_estado' | 'sin_tapa' | 'sin_sello' | 'poco_liquido' | 'nulo_liquido';

export interface DatasetSplitCounts {
  good: number;
  mal_estado: number;
  sin_tapa: number;
  sin_sello: number;
  poco_liquido: number;
  nulo_liquido: number;
  total: number;
  [key: string]: number;
}

export interface ModelEvalCategoryMetric {
  key: string;
  label: string;
  count: number;
  detected_as_defect: number;
  classified_exact: number;
  recall_anomaly: number | null;
  recall_exact: number | null;
  score_min: number | null;
  score_mean: number | null;
  score_max: number | null;
  missing_eval: boolean;
}

export interface ModelConfusionMatrix {
  row_labels: string[];
  row_display_labels: string[];
  col_labels: string[];
  col_display_labels: string[];
  matrix: number[][];
}

export interface ModelMetadataPayload {
  trained_at: string;
  profile: string;
  device_used: string;
  classes: string[];
  all_categories?: string[];
  class_labels?: Record<string, string>;
  input_size: [number, number];
  suggested_threshold: number;
  calibrated_threshold: number | null;
  threshold_source?: string;
  decision_strategy?: string;
  train_counts: Record<string, number>;
  eval_counts: Record<string, number>;
  dataset_warnings?: string[];
  eval_metrics?: {
    good_eval?: {
      total: number;
      false_positives: number;
      false_positive_rate: number | null;
      score_min: number | null;
      score_mean: number | null;
      score_max: number | null;
    };
    by_category?: Record<string, ModelEvalCategoryMetric>;
    confusion_matrix?: ModelConfusionMatrix;
    overall?: {
      eval_total: number;
      anomaly_accuracy: number | null;
      anomaly_recall_defects: number | null;
      classification_accuracy: number | null;
      macro_recall_defect: number | null;
      false_positive_rate: number | null;
    };
  };
}

export interface DetectorMetaResponse {
  available: boolean;
  detector_type: 'mock' | 'onnx';
  active_detector_type?: 'mock' | 'onnx';
  fallback_active?: boolean;
  warning?: string | null;
  data_dir?: string;
  models_dir?: string;
  active_profile: string;
  threshold: number;
  suggested_threshold?: number | null;
  calibrated_threshold?: number | null;
  decision_strategy: string;
  onnx_model_exists: boolean;
  classifier_model_exists: boolean;
  meta_path: string;
  dataset_counts: {
    train: DatasetSplitCounts;
    eval: DatasetSplitCounts;
  };
  meta: ModelMetadataPayload | null;
}

export interface DetectorThresholdResponse {
  ok: boolean;
  threshold: number;
  calibrated_threshold: number | null;
  suggested_threshold: number | null;
  detector_type: 'mock' | 'onnx';
  active_profile: string;
}

export interface DevModeStatus {
  locked: boolean;
  has_pin: boolean;
}

export interface DevModeLockPayload {
  locked: boolean;
  pin?: string;
  new_pin?: string;
  clear_pin?: boolean;
}

export interface DetectorStorageStatus {
  data_dir: string;
  models_dir: string;
  active_profile: string;
  detector_type: 'mock' | 'onnx';
  active_detector_type: 'mock' | 'onnx';
  fallback_active: boolean;
  warning: string | null;
  onnx_model_exists: boolean;
  classifier_model_exists: boolean;
  meta_exists: boolean;
  threshold: number;
}

export interface DetectorImportResponse extends DetectorStorageStatus {
  ok: boolean;
  imported_files: string[];
  profile: string;
}

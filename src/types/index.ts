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

export interface ProductionLine {
  id: string;
  name: string;
  product: string;
  status: 'activa' | 'inactiva';
}

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface Shift {
  id: string;
  name: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm (puede cruzar la medianoche)
  days: number[]; // 0 (Dom) - 6 (Sáb)
}

export interface LineConfig {
  lineId: string;
  nominalSpeedPerMin: number;
  costPerBottle: number;
  currency: 'MXN';
  shifts: Shift[];
  stopThresholdSeconds: number;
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

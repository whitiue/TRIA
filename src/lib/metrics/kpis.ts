import type { Alert, BottleRecord } from '../../types';

export function safeDivide(numerator: number, denominator: number): number | null {
  if (
    denominator <= 0 ||
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator)
  ) {
    return null;
  }
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : null;
}

export function calculateCapacity(
  totalBottles: number,
  elapsedScheduledMinutes: number,
  nominalSpeedPerMin: number | null | undefined
): {
  bottlesPerMin: number | null;
  bottlesPerHour: number | null;
  nominalPercent: number | null;
} {
  const bottlesPerMin = safeDivide(totalBottles, elapsedScheduledMinutes);
  const bottlesPerHour = bottlesPerMin !== null ? bottlesPerMin * 60 : null;
  const nominalPercent =
    bottlesPerMin !== null &&
    nominalSpeedPerMin !== null &&
    nominalSpeedPerMin !== undefined &&
    nominalSpeedPerMin > 0
      ? (bottlesPerMin / nominalSpeedPerMin) * 100
      : null;

  return { bottlesPerMin, bottlesPerHour, nominalPercent };
}

export function calculateQualityPercent(
  goodBottles: number,
  totalBottles: number
): number | null {
  const ratio = safeDivide(goodBottles, totalBottles);
  return ratio !== null ? ratio * 100 : null;
}

export function calculateWaste(
  defectiveBottles: number,
  totalBottles: number,
  costPerBottle: number | null | undefined
): {
  defectiveCount: number;
  defectivePercent: number | null;
  costMxn: number | null;
} {
  const ratio = safeDivide(defectiveBottles, totalBottles);
  const defectivePercent = ratio !== null ? ratio * 100 : null;
  const costMxn =
    costPerBottle !== null && costPerBottle !== undefined && costPerBottle >= 0
      ? defectiveBottles * costPerBottle
      : null;

  return {
    defectiveCount: defectiveBottles,
    defectivePercent,
    costMxn,
  };
}

export function calculateLinePace(records: BottleRecord[]): {
  avgPaceSeconds: number | null;
  maxPaceSeconds: number | null;
} {
  if (records.length < 2) {
    return { avgPaceSeconds: null, maxPaceSeconds: null };
  }

  const timestamps = records
    .map((r) => new Date(r.timestamp).getTime())
    .sort((a, b) => a - b);

  let sumSeconds = 0;
  let maxSeconds = 0;
  let count = 0;

  for (let i = 1; i < timestamps.length; i++) {
    const diffSeconds = Math.max(0, (timestamps[i] - timestamps[i - 1]) / 1000);
    sumSeconds += diffSeconds;
    if (diffSeconds > maxSeconds) {
      maxSeconds = diffSeconds;
    }
    count++;
  }

  return {
    avgPaceSeconds: safeDivide(sumSeconds, count),
    maxPaceSeconds: count > 0 ? maxSeconds : null,
  };
}

export function calculateAlertTimes(alerts: Alert[]): {
  avgAlertLatencySeconds: number | null;
  maxAlertLatencySeconds: number | null;
  avgOperatorReactionSeconds: number | null;
  unattendedAlertsCount: number;
} {
  let latencySum = 0;
  let latencyCount = 0;
  let maxLatency: number | null = null;

  let reactionSum = 0;
  let reactionCount = 0;
  let unattendedAlertsCount = 0;

  for (const alert of alerts) {
    const detectedMs = new Date(alert.detectedAt).getTime();
    const alertedMs = new Date(alert.alertedAt).getTime();
    if (Number.isFinite(detectedMs) && Number.isFinite(alertedMs)) {
      const latencySec = Math.max(0, (alertedMs - detectedMs) / 1000);
      latencySum += latencySec;
      latencyCount++;
      if (maxLatency === null || latencySec > maxLatency) {
        maxLatency = latencySec;
      }
    }

    if (alert.status === 'atendida' && alert.attendedAt) {
      const attendedMs = new Date(alert.attendedAt).getTime();
      if (Number.isFinite(attendedMs) && Number.isFinite(alertedMs)) {
        const reactionSec = Math.max(0, (attendedMs - alertedMs) / 1000);
        reactionSum += reactionSec;
        reactionCount++;
      }
    } else if (alert.status === 'nueva') {
      unattendedAlertsCount++;
    }
  }

  return {
    avgAlertLatencySeconds: safeDivide(latencySum, latencyCount),
    maxAlertLatencySeconds: maxLatency,
    avgOperatorReactionSeconds: safeDivide(reactionSum, reactionCount),
    unattendedAlertsCount,
  };
}

export function calculateOEE(params: {
  totalBottles: number;
  goodBottles: number;
  scheduledMinutes: number;
  totalStopSeconds: number;
  nominalSpeedPerMin: number | null | undefined;
}): {
  availabilityPercent: number | null;
  performancePercent: number | null;
  qualityPercent: number | null;
  overallPercent: number | null;
} {
  const {
    totalBottles,
    goodBottles,
    scheduledMinutes,
    totalStopSeconds,
    nominalSpeedPerMin,
  } = params;

  const scheduledSeconds = scheduledMinutes * 60;
  const runningSeconds = Math.max(0, scheduledSeconds - totalStopSeconds);
  const rawAvailability = safeDivide(runningSeconds, scheduledSeconds);
  const availabilityRatio =
    rawAvailability !== null ? Math.min(1, Math.max(0, rawAvailability)) : null;

  const runningMinutes = runningSeconds / 60;
  const rawPerformance =
    nominalSpeedPerMin !== null &&
    nominalSpeedPerMin !== undefined &&
    nominalSpeedPerMin > 0
      ? safeDivide(totalBottles, nominalSpeedPerMin * runningMinutes)
      : null;
  const performanceRatio =
    rawPerformance !== null ? Math.min(1, Math.max(0, rawPerformance)) : null;

  const qualityRatio = safeDivide(goodBottles, totalBottles);

  const overallRatio =
    availabilityRatio !== null && performanceRatio !== null && qualityRatio !== null
      ? availabilityRatio * performanceRatio * qualityRatio
      : null;

  return {
    availabilityPercent: availabilityRatio !== null ? availabilityRatio * 100 : null,
    performancePercent: performanceRatio !== null ? performanceRatio * 100 : null,
    qualityPercent: qualityRatio !== null ? qualityRatio * 100 : null,
    overallPercent: overallRatio !== null ? overallRatio * 100 : null,
  };
}

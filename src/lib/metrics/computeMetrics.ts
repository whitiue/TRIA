import type {
  Alert,
  AnalysisRange,
  BottleRecord,
  LineConfig,
  Metrics,
  MissingConfigFlags,
} from '../../types';
import { buildDefectsByTypeSeries, buildProductionAndQualitySeries } from './charts';
import {
  calculateAlertTimes,
  calculateCapacity,
  calculateLinePace,
  calculateOEE,
  calculateQualityPercent,
  calculateWaste,
} from './kpis';
import {
  clipIntervalsToMax,
  getScheduledIntervalsInRange,
  sumIntervalsSeconds,
} from './shifts';
import { calculateStops, summarizeStops } from './stops';

export interface ComputeMetricsInput {
  records: BottleRecord[];
  alerts: Alert[];
  config: LineConfig | null | undefined;
  range: AnalysisRange;
  now?: Date;
}

export function getMissingConfigFlags(
  config: LineConfig | null | undefined
): MissingConfigFlags {
  return {
    nominalSpeed: !config || config.nominalSpeedPerMin <= 0,
    costPerBottle:
      !config || config.costPerBottle === undefined || config.costPerBottle < 0,
    shifts: !config || config.shifts.length === 0,
    stopThreshold: !config || config.stopThresholdSeconds <= 0,
  };
}

export function computeMetrics({
  records,
  alerts,
  config,
  range,
  now,
}: ComputeMetricsInput): Metrics {
  const rangeStart = new Date(range.start);
  const rangeEnd = new Date(range.end);
  const effectiveNow = now ?? rangeEnd;

  const missingConfig = getMissingConfigFlags(config);

  const inRangeRecords = records.filter((r) => {
    const ts = new Date(r.timestamp).getTime();
    return ts >= rangeStart.getTime() && ts <= rangeEnd.getTime();
  });

  const inRangeAlerts = alerts.filter((a) => {
    const ts = new Date(a.detectedAt).getTime();
    return ts >= rangeStart.getTime() && ts <= rangeEnd.getTime();
  });

  const totalBottles = inRangeRecords.length;
  let goodBottles = 0;
  let defectiveBottles = 0;

  for (const record of inRangeRecords) {
    if (record.status === 'correcta') {
      goodBottles++;
    } else {
      defectiveBottles++;
    }
  }

  const shifts = config?.shifts ?? [];
  const scheduledIntervals = getScheduledIntervalsInRange(shifts, rangeStart, rangeEnd);
  const elapsedIntervals = clipIntervalsToMax(scheduledIntervals, effectiveNow);

  const scheduledMinutes = sumIntervalsSeconds(scheduledIntervals) / 60;
  const elapsedScheduledMinutes = sumIntervalsSeconds(elapsedIntervals) / 60;

  const nominalSpeed = !missingConfig.nominalSpeed ? config!.nominalSpeedPerMin : null;
  const costPerBottle = !missingConfig.costPerBottle ? config!.costPerBottle : null;

  const capacity = calculateCapacity(
    totalBottles,
    elapsedScheduledMinutes,
    nominalSpeed
  );
  const qualityPercent = calculateQualityPercent(goodBottles, totalBottles);
  const waste = calculateWaste(defectiveBottles, totalBottles, costPerBottle);
  const pace = calculateLinePace(inRangeRecords);
  const alertTimes = calculateAlertTimes(inRangeAlerts);

  const stops = calculateStops(inRangeRecords, config, rangeStart, rangeEnd, now);
  const stopsSummary = summarizeStops(stops);

  const oee = calculateOEE({
    totalBottles,
    goodBottles,
    scheduledMinutes: elapsedScheduledMinutes,
    totalStopSeconds: stopsSummary.totalSeconds,
    nominalSpeedPerMin: nominalSpeed,
  });

  const { productionByInterval, qualityOverTime } = buildProductionAndQualitySeries(
    inRangeRecords,
    rangeStart,
    rangeEnd,
    nominalSpeed
  );
  const defectsByType = buildDefectsByTypeSeries(inRangeRecords);

  return {
    range,
    scheduledMinutes,
    elapsedScheduledMinutes,
    totalBottles,
    goodBottles,
    defectiveBottles,
    capacity,
    qualityPercent,
    waste,
    times: {
      ...pace,
      ...alertTimes,
    },
    stops: stopsSummary,
    oee,
    charts: {
      productionByInterval,
      qualityOverTime,
      defectsByType,
    },
    missingConfig,
  };
}

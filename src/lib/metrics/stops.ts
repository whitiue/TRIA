import type { BottleRecord, LineConfig, Stop } from '../../types';
import {
  findContainingInterval,
  getScheduledIntervalsInRange,
  type TimeInterval,
} from './shifts';

export interface StopsSummary {
  count: number;
  totalSeconds: number;
  longestSeconds: number | null;
  ongoingStop: Stop | null;
  items: Stop[];
}

function isSameInterval(a: TimeInterval | null, b: TimeInterval | null): boolean {
  if (!a || !b) return false;
  return a.start.getTime() === b.start.getTime() && a.end.getTime() === b.end.getTime();
}

/**
 * Detecta paros dentro de turnos programados cuando transcurren estrictamente más de
 * `stopThresholdSeconds` segundos entre dos botellas consecutivas o desde la última
 * botella hasta `now` si el turno sigue activo.
 * Los huecos fuera de turno NO se cuentan como paros.
 */
export function calculateStops(
  records: BottleRecord[],
  config: Pick<LineConfig, 'shifts' | 'stopThresholdSeconds'> | null | undefined,
  rangeStart: Date,
  rangeEnd: Date,
  now?: Date
): Stop[] {
  if (!config || config.shifts.length === 0 || config.stopThresholdSeconds <= 0) {
    return [];
  }

  const threshold = config.stopThresholdSeconds;
  const scheduledIntervals = getScheduledIntervalsInRange(
    config.shifts,
    rangeStart,
    rangeEnd
  );
  if (scheduledIntervals.length === 0) {
    return [];
  }

  const inRange = records
    .filter((r) => {
      const ts = new Date(r.timestamp).getTime();
      return ts >= rangeStart.getTime() && ts <= rangeEnd.getTime();
    })
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  if (inRange.length === 0) {
    return [];
  }

  const stops: Stop[] = [];
  const lineId = inRange[0].lineId;

  for (let i = 1; i < inRange.length; i++) {
    const prev = inRange[i - 1];
    const curr = inRange[i];
    const prevDate = new Date(prev.timestamp);
    const currDate = new Date(curr.timestamp);

    const prevInterval = findContainingInterval(prevDate, scheduledIntervals);
    const currInterval = findContainingInterval(currDate, scheduledIntervals);

    // Solo es paro si ambas botellas están en el mismo bloque continuo de turno
    if (!isSameInterval(prevInterval, currInterval)) {
      continue;
    }

    const gapSeconds = (currDate.getTime() - prevDate.getTime()) / 1000;
    if (gapSeconds > threshold) {
      stops.push({
        id: `stop-${stops.length + 1}`,
        lineId,
        startedAt: prev.timestamp,
        endedAt: curr.timestamp,
        durationSeconds: Math.round(gapSeconds),
        ongoing: false,
      });
    }
  }

  // Verificar paro en curso después del último registro si se proporcionó `now` y el turno sigue activo
  if (now) {
    const lastRecord = inRange[inRange.length - 1];
    const lastDate = new Date(lastRecord.timestamp);
    const lastInterval = findContainingInterval(lastDate, scheduledIntervals);
    const nowInterval = findContainingInterval(now, scheduledIntervals);

    if (
      lastInterval &&
      isSameInterval(lastInterval, nowInterval) &&
      now.getTime() > lastDate.getTime()
    ) {
      const ongoingSeconds = (now.getTime() - lastDate.getTime()) / 1000;
      if (ongoingSeconds > threshold) {
        stops.push({
          id: `stop-ongoing`,
          lineId,
          startedAt: lastRecord.timestamp,
          durationSeconds: Math.round(ongoingSeconds),
          ongoing: true,
        });
      }
    }
  }

  return stops;
}

export function summarizeStops(stops: Stop[]): StopsSummary {
  if (stops.length === 0) {
    return {
      count: 0,
      totalSeconds: 0,
      longestSeconds: null,
      ongoingStop: null,
      items: [],
    };
  }

  let totalSeconds = 0;
  let longestSeconds = 0;
  let ongoingStop: Stop | null = null;

  for (const stop of stops) {
    totalSeconds += stop.durationSeconds;
    if (stop.durationSeconds > longestSeconds) {
      longestSeconds = stop.durationSeconds;
    }
    if (stop.ongoing) {
      ongoingStop = stop;
    }
  }

  return {
    count: stops.length,
    totalSeconds,
    longestSeconds,
    ongoingStop,
    items: stops,
  };
}

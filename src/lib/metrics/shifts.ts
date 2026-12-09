import { addDays, endOfDay, setHours, setMinutes, startOfDay } from 'date-fns';
import type {
  AnalysisRange,
  AnalysisRangePreset,
  LineConfig,
  Shift,
} from '../../types';

export interface TimeInterval {
  start: Date;
  end: Date;
}

const MINUTES_PER_DAY = 24 * 60;

export function parseTimeToMinutes(hhmm: string): number {
  const [hoursStr, minutesStr] = hhmm.split(':');
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return NaN;
  }
  return hours * 60 + minutes;
}

/**
 * Expande los turnos a una semana normalizada (incluyendo cruce de medianoche)
 * y valida si algún par de turnos se traslapa en el mismo día/hora.
 */
export function doShiftsOverlap(shifts: Shift[]): boolean {
  const normalized: Array<{ shiftId: string; start: number; end: number }> = [];

  for (const shift of shifts) {
    const startMin = parseTimeToMinutes(shift.startTime);
    const endMin = parseTimeToMinutes(shift.endTime);
    if (Number.isNaN(startMin) || Number.isNaN(endMin)) continue;

    const crossesMidnight = endMin <= startMin;
    const duration = crossesMidnight
      ? MINUTES_PER_DAY - startMin + endMin
      : endMin - startMin;

    if (duration <= 0) continue;

    for (const day of shift.days) {
      if (day < 0 || day > 6) continue;
      const baseStart = day * MINUTES_PER_DAY + startMin;
      normalized.push({
        shiftId: shift.id,
        start: baseStart,
        end: baseStart + duration,
      });
      // Duplicar semana siguiente y anterior para detectar traslapes al cruzar domingo/sábado
      normalized.push({
        shiftId: shift.id,
        start: baseStart + 7 * MINUTES_PER_DAY,
        end: baseStart + duration + 7 * MINUTES_PER_DAY,
      });
    }
  }

  normalized.sort((a, b) => a.start - b.start);

  for (let i = 1; i < normalized.length; i++) {
    const prev = normalized[i - 1];
    const curr = normalized[i];
    if (curr.start < prev.end && prev.shiftId !== curr.shiftId) {
      return true;
    }
    if (
      curr.start < prev.end &&
      prev.shiftId === curr.shiftId &&
      prev.start !== curr.start
    ) {
      return true;
    }
  }

  return false;
}

export function mergeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: TimeInterval[] = [{ ...sorted[0] }];

  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.start.getTime() <= last.end.getTime()) {
      if (curr.end.getTime() > last.end.getTime()) {
        last.end = curr.end;
      }
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

export function getScheduledIntervalsInRange(
  shifts: Shift[],
  rangeStart: Date,
  rangeEnd: Date
): TimeInterval[] {
  if (shifts.length === 0 || rangeEnd.getTime() <= rangeStart.getTime()) {
    return [];
  }

  const rawIntervals: TimeInterval[] = [];
  // Empezar un día antes para capturar turnos nocturnos que iniciaron el día previo
  let cursor = addDays(startOfDay(rangeStart), -1);
  const lastDay = startOfDay(rangeEnd);

  while (cursor.getTime() <= lastDay.getTime()) {
    const dayOfWeek = cursor.getDay();

    for (const shift of shifts) {
      if (!shift.days.includes(dayOfWeek)) continue;

      const startMin = parseTimeToMinutes(shift.startTime);
      const endMin = parseTimeToMinutes(shift.endTime);
      if (Number.isNaN(startMin) || Number.isNaN(endMin)) continue;

      const shiftStart = new Date(cursor.getTime() + startMin * 60_000);
      const crossesMidnight = endMin <= startMin;
      const shiftEndBase = crossesMidnight ? addDays(cursor, 1) : cursor;
      const shiftEnd = new Date(shiftEndBase.getTime() + endMin * 60_000);

      const clippedStartMs = Math.max(shiftStart.getTime(), rangeStart.getTime());
      const clippedEndMs = Math.min(shiftEnd.getTime(), rangeEnd.getTime());

      if (clippedEndMs > clippedStartMs) {
        rawIntervals.push({
          start: new Date(clippedStartMs),
          end: new Date(clippedEndMs),
        });
      }
    }

    cursor = addDays(cursor, 1);
  }

  return mergeIntervals(rawIntervals);
}

export function clipIntervalsToMax(
  intervals: TimeInterval[],
  maxDate: Date
): TimeInterval[] {
  const maxMs = maxDate.getTime();
  const clipped: TimeInterval[] = [];

  for (const interval of intervals) {
    const startMs = interval.start.getTime();
    const endMs = Math.min(interval.end.getTime(), maxMs);
    if (endMs > startMs) {
      clipped.push({
        start: interval.start,
        end: new Date(endMs),
      });
    }
  }

  return clipped;
}

export function sumIntervalsSeconds(intervals: TimeInterval[]): number {
  return intervals.reduce(
    (acc, item) => acc + (item.end.getTime() - item.start.getTime()) / 1000,
    0
  );
}

export function findContainingInterval(
  date: Date,
  intervals: TimeInterval[]
): TimeInterval | null {
  const ts = date.getTime();
  for (const interval of intervals) {
    if (ts >= interval.start.getTime() && ts <= interval.end.getTime()) {
      return interval;
    }
  }
  return null;
}

export function resolvePresetRange(
  preset: AnalysisRangePreset,
  config: LineConfig | null | undefined,
  referenceNow: Date
): AnalysisRange {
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
}

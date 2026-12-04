import { format } from 'date-fns';
import type { BottleRecord } from '../../types';
import { calculateQualityPercent } from './kpis';

const DEFAULT_DEFECT_TYPES = [
  'Botella sin tapa',
  'Sello mal colocado',
  'Boca dañada',
  'Botella deformada',
] as const;

export function buildProductionAndQualitySeries(
  records: BottleRecord[],
  rangeStart: Date,
  rangeEnd: Date,
  nominalSpeedPerMin: number | null | undefined
): {
  productionByInterval: Array<{
    label: string;
    bottles: number;
    nominalTarget: number | null;
  }>;
  qualityOverTime: Array<{
    label: string;
    qualityPercent: number | null;
  }>;
} {
  const durationMinutes = (rangeEnd.getTime() - rangeStart.getTime()) / 60_000;
  if (durationMinutes <= 0 || records.length === 0) {
    return { productionByInterval: [], qualityOverTime: [] };
  }

  // Rangos cortos (<= 2 horas): cubetas de 5 min; rangos largos: cubetas de 1 hora
  const bucketMinutes = durationMinutes <= 120 ? 5 : 60;
  const bucketMs = bucketMinutes * 60_000;
  const nominalTarget =
    nominalSpeedPerMin !== null &&
    nominalSpeedPerMin !== undefined &&
    nominalSpeedPerMin > 0
      ? nominalSpeedPerMin * bucketMinutes
      : null;

  const bucketCount = Math.max(
    1,
    Math.ceil((rangeEnd.getTime() - rangeStart.getTime()) / bucketMs)
  );

  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const startMs = rangeStart.getTime() + index * bucketMs;
    return {
      label: format(new Date(startMs), 'HH:mm'),
      total: 0,
      good: 0,
    };
  });

  const startBaseMs = rangeStart.getTime();
  for (const record of records) {
    const ts = new Date(record.timestamp).getTime();
    if (ts < startBaseMs || ts > rangeEnd.getTime()) continue;
    const idx = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((ts - startBaseMs) / bucketMs))
    );
    buckets[idx].total += 1;
    if (record.status === 'correcta') {
      buckets[idx].good += 1;
    }
  }

  return {
    productionByInterval: buckets.map((b) => ({
      label: b.label,
      bottles: b.total,
      nominalTarget,
    })),
    qualityOverTime: buckets.map((b) => ({
      label: b.label,
      qualityPercent: calculateQualityPercent(b.good, b.total),
    })),
  };
}

export function buildDefectsByTypeSeries(
  records: BottleRecord[],
  knownTypes: readonly string[] = DEFAULT_DEFECT_TYPES
): Array<{ type: string; count: number }> {
  const counts = new Map<string, number>();
  for (const type of knownTypes) {
    counts.set(type, 0);
  }

  for (const record of records) {
    if (record.status !== 'defectuosa') continue;
    const type = record.defectType?.trim() || 'Otro defecto';
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }

  return Array.from(counts.entries()).map(([type, count]) => ({
    type,
    count,
  }));
}

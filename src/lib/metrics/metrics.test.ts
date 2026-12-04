import { describe, expect, it } from 'vitest';
import type { Alert, BottleRecord, LineConfig, Shift } from '../../types';
import {
  buildDefectsByTypeSeries,
  buildProductionAndQualitySeries,
  calculateAlertTimes,
  calculateCapacity,
  calculateLinePace,
  calculateOEE,
  calculateQualityPercent,
  calculateStops,
  calculateWaste,
  computeMetrics,
  doShiftsOverlap,
  getScheduledIntervalsInRange,
  safeDivide,
  sumIntervalsSeconds,
} from './index';

const baseConfig: LineConfig = {
  lineId: '1',
  nominalSpeedPerMin: 120,
  costPerBottle: 4.5,
  currency: 'MXN',
  stopThresholdSeconds: 30,
  shifts: [
    {
      id: 's1',
      name: 'Turno matutino',
      startTime: '07:00',
      endTime: '15:00',
      days: [1, 2, 3, 4, 5], // Lunes a viernes
    },
  ],
};

function makeBottle(
  id: string,
  isoTime: string,
  status: 'correcta' | 'defectuosa' = 'correcta',
  defectType?: string
): BottleRecord {
  return {
    id,
    lineId: '1',
    timestamp: isoTime,
    status,
    defectType,
  };
}

describe('Fórmulas puras de métricas (src/lib/metrics)', () => {
  it('maneja división entre cero devolviendo null', () => {
    expect(safeDivide(10, 0)).toBeNull();
    expect(safeDivide(10, -5)).toBeNull();
    expect(calculateQualityPercent(0, 0)).toBeNull();
    expect(calculateCapacity(100, 0, 120)).toEqual({
      bottlesPerMin: null,
      bottlesPerHour: null,
      nominalPercent: null,
    });
  });

  it('maneja rango vacío y un solo registro', () => {
    const emptyRange = {
      preset: 'last_hour' as const,
      start: '2026-12-03T08:00:00',
      end: '2026-12-03T09:00:00',
    };

    const emptyMetrics = computeMetrics({
      records: [],
      alerts: [],
      config: baseConfig,
      range: emptyRange,
    });

    expect(emptyMetrics.totalBottles).toBe(0);
    expect(emptyMetrics.qualityPercent).toBeNull();
    expect(emptyMetrics.times.avgPaceSeconds).toBeNull();
    expect(emptyMetrics.times.maxPaceSeconds).toBeNull();
    expect(emptyMetrics.oee.overallPercent).toBeNull();

    const singleRecord = [makeBottle('b1', '2026-12-03T08:15:00')];
    const singleMetrics = computeMetrics({
      records: singleRecord,
      alerts: [],
      config: baseConfig,
      range: emptyRange,
    });

    expect(singleMetrics.totalBottles).toBe(1);
    expect(singleMetrics.qualityPercent).toBe(100);
    expect(singleMetrics.times.avgPaceSeconds).toBeNull();
    expect(singleMetrics.times.maxPaceSeconds).toBeNull();
    expect(singleMetrics.stops.count).toBe(0);
  });

  it('reporta configuración faltante cuando config es null o incompleta', () => {
    const metrics = computeMetrics({
      records: [makeBottle('b1', '2026-12-03T08:15:00', 'defectuosa', 'Boca dañada')],
      alerts: [],
      config: null,
      range: {
        preset: 'last_hour',
        start: '2026-12-03T08:00:00',
        end: '2026-12-03T09:00:00',
      },
    });

    expect(metrics.missingConfig).toEqual({
      nominalSpeed: true,
      costPerBottle: true,
      shifts: true,
      stopThreshold: true,
    });
    expect(metrics.capacity.bottlesPerMin).toBeNull();
    expect(metrics.waste.costMxn).toBeNull();
    expect(metrics.oee.overallPercent).toBeNull();
  });

  it('calcula calidad y desperdicio con todas correctas y todas defectuosas', () => {
    expect(calculateQualityPercent(50, 50)).toBe(100);
    expect(calculateQualityPercent(0, 50)).toBe(0);

    const allDefective = calculateWaste(20, 20, 4.5);
    expect(allDefective.defectiveCount).toBe(20);
    expect(allDefective.defectivePercent).toBe(100);
    expect(allDefective.costMxn).toBe(90);

    const allGood = calculateWaste(0, 20, 4.5);
    expect(allGood.defectiveCount).toBe(0);
    expect(allGood.defectivePercent).toBe(0);
    expect(allGood.costMxn).toBe(0);
  });

  it('detecta paro solo cuando supera estrictamente el umbral X (en umbral no cuenta)', () => {
    const rangeStart = new Date('2026-12-03T08:00:00');
    const rangeEnd = new Date('2026-12-03T09:00:00');

    const records = [
      makeBottle('b1', '2026-12-03T08:00:00'),
      // Exactamente 30s -> NO es paro
      makeBottle('b2', '2026-12-03T08:00:30'),
      // 31s -> SÍ es paro
      makeBottle('b3', '2026-12-03T08:01:01'),
    ];

    const stops = calculateStops(records, baseConfig, rangeStart, rangeEnd);
    expect(stops).toHaveLength(1);
    expect(stops[0].startedAt).toBe('2026-12-03T08:00:30');
    expect(stops[0].endedAt).toBe('2026-12-03T08:01:01');
    expect(stops[0].durationSeconds).toBe(31);
    expect(stops[0].ongoing).toBe(false);
  });

  it('detecta paro en curso cuando la última botella supera X segundos y el turno sigue activo', () => {
    const rangeStart = new Date('2026-12-03T08:00:00');
    const rangeEnd = new Date('2026-12-03T09:00:00');
    const now = new Date('2026-12-03T08:10:45');

    const records = [makeBottle('b1', '2026-12-03T08:10:00')];

    const stops = calculateStops(records, baseConfig, rangeStart, rangeEnd, now);
    expect(stops).toHaveLength(1);
    expect(stops[0].ongoing).toBe(true);
    expect(stops[0].endedAt).toBeUndefined();
    expect(stops[0].durationSeconds).toBe(45);
  });

  it('ignora huecos fuera de turno (no cuentan como paros)', () => {
    // 2026-12-03 es jueves (día 4), turno 07:00-15:00. Entre 14:59:50 del jueves y 07:00:10 del viernes NO es paro.
    const rangeStart = new Date('2026-12-03T14:55:00');
    const rangeEnd = new Date('2026-12-04T07:05:00');

    const records = [
      makeBottle('b1', '2026-12-03T14:59:50'),
      makeBottle('b2', '2026-12-04T07:00:10'),
    ];

    const stops = calculateStops(records, baseConfig, rangeStart, rangeEnd);
    expect(stops).toHaveLength(0);
  });

  it('soporta turnos que cruzan la medianoche y valida traslapes', () => {
    const nightShift: Shift = {
      id: 'n1',
      name: 'Turno nocturno',
      startTime: '22:00',
      endTime: '06:00',
      days: [4], // Jueves 22:00 -> Viernes 06:00
    };

    const intervals = getScheduledIntervalsInRange(
      [nightShift],
      new Date('2026-12-03T21:00:00'),
      new Date('2026-12-04T07:00:00')
    );

    expect(intervals).toHaveLength(1);
    expect(sumIntervalsSeconds(intervals) / 3600).toBe(8);

    const records = [
      makeBottle('b1', '2026-12-03T23:59:40'),
      makeBottle('b2', '2026-12-04T00:00:25'), // 45s cruzando medianoche -> sí es paro
    ];

    const stops = calculateStops(
      records,
      { shifts: [nightShift], stopThresholdSeconds: 30 },
      new Date('2026-12-03T22:00:00'),
      new Date('2026-12-04T06:00:00')
    );
    expect(stops).toHaveLength(1);
    expect(stops[0].durationSeconds).toBe(45);

    // Traslape al cruzar medianoche contra turno matutino del viernes
    const overlappingMorning: Shift = {
      id: 'm1',
      name: 'Matutino temprano',
      startTime: '05:30',
      endTime: '13:30',
      days: [5],
    };
    expect(doShiftsOverlap([nightShift, overlappingMorning])).toBe(true);

    const nonOverlappingMorning: Shift = {
      id: 'm2',
      name: 'Matutino normal',
      startTime: '07:00',
      endTime: '15:00',
      days: [5],
    };
    expect(doShiftsOverlap([nightShift, nonOverlappingMorning])).toBe(false);
  });

  it('limita el rendimiento a 100% y el OEE es exactamente el producto de sus tres componentes', () => {
    // 1500 botellas en 10 min corriendo a nominal 120/min => 1500/1200 = 125% -> tope 100%
    const cappedOee = calculateOEE({
      totalBottles: 1500,
      goodBottles: 1350,
      scheduledMinutes: 12,
      totalStopSeconds: 120, // 2 min paro => 10 min corriendo
      nominalSpeedPerMin: 120,
    });

    expect(cappedOee.performancePercent).toBe(100);
    expect(cappedOee.availabilityPercent).toBeCloseTo((10 / 12) * 100, 6);
    expect(cappedOee.qualityPercent).toBeCloseTo(90, 6);
    expect(cappedOee.overallPercent).toBeCloseTo(
      (cappedOee.availabilityPercent! / 100) *
        (cappedOee.performancePercent! / 100) *
        (cappedOee.qualityPercent! / 100) *
        100,
      6
    );

    // Caso normal sin tope (< 100% rendimiento)
    const normalOee = calculateOEE({
      totalBottles: 900,
      goodBottles: 810,
      scheduledMinutes: 10,
      totalStopSeconds: 60, // 9 min corriendo -> max 1080 bot -> 900/1080 = 83.33%
      nominalSpeedPerMin: 120,
    });
    expect(normalOee.availabilityPercent).toBeCloseTo(90, 6);
    expect(normalOee.performancePercent).toBeCloseTo((900 / (120 * 9)) * 100, 6);
    expect(normalOee.qualityPercent).toBeCloseTo(90, 6);
    expect(normalOee.overallPercent).toBeCloseTo(
      (normalOee.availabilityPercent! / 100) *
        (normalOee.performancePercent! / 100) *
        (normalOee.qualityPercent! / 100) *
        100,
      6
    );
  });

  it('calcula ritmo de línea, latencia de alerta y tiempo de reacción con alertas sin atender', () => {
    const records = [
      makeBottle('b1', '2026-12-03T08:00:00'),
      makeBottle('b2', '2026-12-03T08:00:01'),
      makeBottle('b3', '2026-12-03T08:00:04'),
    ];
    expect(calculateLinePace(records)).toEqual({
      avgPaceSeconds: 2,
      maxPaceSeconds: 3,
    });

    const alerts: Alert[] = [
      {
        id: 'a1',
        lineId: '1',
        type: 'Botella sin tapa',
        bottleId: 'b1',
        detectedAt: '2026-12-03T08:00:00.000Z',
        alertedAt: '2026-12-03T08:00:02.000Z', // 2s latencia
        attendedAt: '2026-12-03T08:00:22.000Z', // 20s reacción
        operationTime: '01:00:00',
        timestamp: '08:00:02',
        status: 'atendida',
      },
      {
        id: 'a2',
        lineId: '1',
        type: 'Boca dañada',
        bottleId: 'b2',
        detectedAt: '2026-12-03T08:01:00.000Z',
        alertedAt: '2026-12-03T08:01:04.000Z', // 4s latencia
        operationTime: '01:01:00',
        timestamp: '08:01:04',
        status: 'nueva',
      },
    ];

    expect(calculateAlertTimes(alerts)).toEqual({
      avgAlertLatencySeconds: 3,
      maxAlertLatencySeconds: 4,
      avgOperatorReactionSeconds: 20,
      unattendedAlertsCount: 1,
    });
  });

  it('construye series de gráficas para intervalos y defectos por tipo', () => {
    const records = [
      makeBottle('b1', '2026-12-03T08:01:00', 'correcta'),
      makeBottle('b2', '2026-12-03T08:02:00', 'defectuosa', 'Botella sin tapa'),
      makeBottle('b3', '2026-12-03T08:07:00', 'correcta'),
    ];

    const shortSeries = buildProductionAndQualitySeries(
      records,
      new Date('2026-12-03T08:00:00'),
      new Date('2026-12-03T08:15:00'),
      120
    );
    expect(shortSeries.productionByInterval).toHaveLength(3);
    expect(shortSeries.productionByInterval[0].bottles).toBe(2);
    expect(shortSeries.productionByInterval[0].nominalTarget).toBe(600);
    expect(shortSeries.qualityOverTime[0].qualityPercent).toBe(50);
    expect(shortSeries.qualityOverTime[1].qualityPercent).toBe(100);

    const defects = buildDefectsByTypeSeries(records);
    expect(defects.find((d) => d.type === 'Botella sin tapa')?.count).toBe(1);
    expect(defects.find((d) => d.type === 'Boca dañada')?.count).toBe(0);
  });
});

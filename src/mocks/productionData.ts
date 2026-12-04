import {
  addDays,
  format,
  setHours,
  setMilliseconds,
  setMinutes,
  setSeconds,
} from 'date-fns';
import type { Alert, BottleRecord, LineConfig } from '../types';
import { formatOperationTime, MOCK_DEFECT_TYPES } from './data';

export const DEFAULT_LINE_1_CONFIG: LineConfig = {
  lineId: '1',
  nominalSpeedPerMin: 120,
  costPerBottle: 4.5,
  currency: 'MXN',
  stopThresholdSeconds: 30,
  shifts: [
    {
      id: 'shift-matutino',
      name: 'Turno matutino',
      startTime: '07:00',
      endTime: '15:00',
      days: [1, 2, 3, 4, 5],
    },
  ],
};

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Devuelve una fecha ancla determinista (día hábil <= ahora a las 14:45:00)
 * para que las 8 horas del turno matutino (07:00–15:00) siempre tengan datos
 * consistentes en cualquier horario o día que se ejecute la aplicación o CI.
 */
export function getMockReferenceNow(): Date {
  const realNow = new Date();
  let candidate = setMilliseconds(
    setSeconds(setMinutes(setHours(realNow, 14), 45), 0),
    0
  );

  // Retroceder hasta encontrar un día hábil (Lun-Vie) cuya hora 14:45 no sea futura
  for (let i = 0; i < 7; i++) {
    const day = candidate.getDay();
    const isWeekday = day >= 1 && day <= 5;
    if (isWeekday && candidate.getTime() <= realNow.getTime()) {
      return candidate;
    }
    candidate = addDays(candidate, -1);
  }
  return candidate;
}

interface GeneratedDataset {
  referenceNow: Date;
  records: BottleRecord[];
  alerts: Alert[];
}

let cachedDataset: GeneratedDataset | null = null;

export function getMockProductionDataset(): GeneratedDataset {
  const referenceNow = getMockReferenceNow();
  if (
    cachedDataset &&
    cachedDataset.referenceNow.getTime() === referenceNow.getTime()
  ) {
    return cachedDataset;
  }

  const rng = createSeededRng(20261203);
  const shiftStart = setMilliseconds(
    setSeconds(setMinutes(setHours(referenceNow, 7), 0), 0),
    0
  );
  // Última botella 50s antes de referenceNow (14:44:10) para tener 1 paro en curso
  const lastBottleMs = referenceNow.getTime() - 50_000;

  // 4 paros cerrados de duración variada dentro del turno (además del paro en curso)
  const plannedStops = [
    { startOffsetSec: 4320, durationSec: 45 }, // ~08:12
    { startOffsetSec: 10020, durationSec: 135 }, // ~09:47
    { startOffsetSec: 15900, durationSec: 270 }, // ~11:25
    { startOffsetSec: 22680, durationSec: 85 }, // ~13:18
  ];

  const records: BottleRecord[] = [];
  const alerts: Alert[] = [];

  let cursorMs = shiftStart.getTime();
  let stopIdx = 0;
  let bottleCounter = 1;
  let alertCounter = 1;

  while (cursorMs <= lastBottleMs) {
    const elapsedSec = (cursorMs - shiftStart.getTime()) / 1000;

    if (
      stopIdx < plannedStops.length &&
      elapsedSec >= plannedStops[stopIdx].startOffsetSec
    ) {
      cursorMs += plannedStops[stopIdx].durationSec * 1000;
      stopIdx++;
      continue;
    }

    const isDefective = rng() < 0.03;
    const defectType = isDefective
      ? MOCK_DEFECT_TYPES[Math.floor(rng() * MOCK_DEFECT_TYPES.length)]
      : undefined;

    const timestamp = new Date(cursorMs).toISOString();
    const bottleId = `bot-${bottleCounter++}`;

    records.push({
      id: bottleId,
      lineId: '1',
      timestamp,
      status: isDefective ? 'defectuosa' : 'correcta',
      defectType,
    });

    if (isDefective && defectType) {
      const latencySec = 1 + Math.floor(rng() * 4); // 1–4 s
      const alertedMs = cursorMs + latencySec * 1000;

      alerts.push({
        id: `alt-${alertCounter++}`,
        lineId: '1',
        type: defectType,
        bottleId,
        detectedAt: timestamp,
        alertedAt: new Date(alertedMs).toISOString(),
        operationTime: formatOperationTime(elapsedSec),
        timestamp: format(new Date(alertedMs), 'HH:mm:ss'),
        status: 'nueva',
      });
    }

    // Ritmo cercano a 120 botellas/min (~0.5 s por botella)
    const stepMs = 450 + Math.floor(rng() * 110);
    cursorMs += stepMs;
  }

  // Ordenar de más reciente a más antigua y conservar solo 20 alertas para pruebas
  alerts.sort(
    (a, b) => new Date(b.alertedAt).getTime() - new Date(a.alertedAt).getTime()
  );

  const limitedAlerts = alerts.slice(0, 20).map((alert, idx) => {
    if (idx < 16) return alert;
    const reactionSec = 15 + idx * 10;
    return {
      ...alert,
      status: 'atendida' as const,
      attendedAt: new Date(
        new Date(alert.alertedAt).getTime() + reactionSec * 1000
      ).toISOString(),
    };
  });

  cachedDataset = { referenceNow, records, alerts: limitedAlerts };
  return cachedDataset;
}

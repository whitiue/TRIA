import type { LineConfig } from '../types';
import { doShiftsOverlap } from '../lib/metrics';

export interface ConfigValidationErrors {
  nominalSpeed?: string;
  costPerBottle?: string;
  stopThreshold?: string;
  shifts?: string;
}

export function validateLineConfigInput(input: {
  nominalSpeed: string;
  costPerBottle: string;
  stopThreshold: string;
  shifts: LineConfig['shifts'];
}): ConfigValidationErrors {
  const next: ConfigValidationErrors = {};
  const speedNum = Number(input.nominalSpeed);
  const costNum = Number(input.costPerBottle);
  const thresholdNum = Number(input.stopThreshold);

  if (!input.nominalSpeed.trim() || Number.isNaN(speedNum) || speedNum <= 0) {
    next.nominalSpeed = 'La velocidad nominal debe ser un número mayor a 0.';
  }

  if (!input.costPerBottle.trim() || Number.isNaN(costNum) || costNum < 0) {
    next.costPerBottle = 'El costo por botella debe ser un número mayor o igual a 0.';
  }

  if (
    !input.stopThreshold.trim() ||
    !Number.isInteger(thresholdNum) ||
    thresholdNum <= 0
  ) {
    next.stopThreshold = 'El umbral de paro debe ser un entero mayor a 0 segundos.';
  }

  if (input.shifts.length === 0) {
    next.shifts = 'Agrega al menos un turno de trabajo.';
  } else if (
    input.shifts.some(
      (s) =>
        !s.name.trim() ||
        !s.startTime ||
        !s.endTime ||
        s.days.length === 0 ||
        s.startTime === s.endTime
    )
  ) {
    next.shifts =
      'Cada turno debe tener nombre, hora de inicio/fin distintas y al menos un día seleccionado.';
  } else if (doShiftsOverlap(input.shifts)) {
    next.shifts = 'Los horarios de los turnos no pueden traslaparse.';
  }

  return next;
}

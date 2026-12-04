import { ArrowLeft, Check, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Header } from '../components/Header';
import { Panel } from '../components/Panel';
import {
  configService,
  linesService,
  validateLineConfigInput,
  type ConfigValidationErrors,
} from '../services';
import type { LineConfig, ProductionLine, Shift } from '../types';

const WEEKDAYS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' },
  { value: 5, label: 'Vie' },
  { value: 6, label: 'Sáb' },
] as const;

function createEmptyShift(index: number): Shift {
  return {
    id: `shift-${Date.now()}-${index}`,
    name: `Turno ${index + 1}`,
    startTime: '15:00',
    endTime: '23:00',
    days: [1, 2, 3, 4, 5],
  };
}

export function LineConfigPage() {
  const { id = '1' } = useParams<{ id: string }>();

  const [line, setLine] = useState<ProductionLine | null>(null);
  const [nominalSpeed, setNominalSpeed] = useState('');
  const [costPerBottle, setCostPerBottle] = useState('');
  const [stopThreshold, setStopThreshold] = useState('30');
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errors, setErrors] = useState<ConfigValidationErrors>({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSavedNotice(false);

    Promise.all([linesService.getLine(id), configService.getConfig(id)])
      .then(([lineData, cfg]) => {
        if (!active) return;
        setLine(lineData);
        if (cfg) {
          setNominalSpeed(String(cfg.nominalSpeedPerMin));
          setCostPerBottle(String(cfg.costPerBottle));
          setStopThreshold(String(cfg.stopThresholdSeconds));
          setShifts(cfg.shifts);
        } else {
          setNominalSpeed('');
          setCostPerBottle('');
          setStopThreshold('30');
          setShifts([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const handleShiftChange = (shiftId: string, patch: Partial<Shift>) => {
    setSavedNotice(false);
    setShifts((prev) => prev.map((s) => (s.id === shiftId ? { ...s, ...patch } : s)));
  };

  const handleToggleDay = (shiftId: string, dayValue: number) => {
    setSavedNotice(false);
    setShifts((prev) =>
      prev.map((s) => {
        if (s.id !== shiftId) return s;
        const exists = s.days.includes(dayValue);
        const days = exists
          ? s.days.filter((d) => d !== dayValue)
          : [...s.days, dayValue].sort((a, b) => a - b);
        return { ...s, days };
      })
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavedNotice(false);
    const nextErrors = validateLineConfigInput({
      nominalSpeed,
      costPerBottle,
      stopThreshold,
      shifts,
    });
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    const payload: LineConfig = {
      lineId: id,
      nominalSpeedPerMin: Number(nominalSpeed),
      costPerBottle: Number(costPerBottle),
      currency: 'MXN',
      stopThresholdSeconds: Number(stopThreshold),
      shifts,
    };

    setSaving(true);
    try {
      await configService.saveConfig(payload);
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <div className="w-full bg-black/15 backdrop-blur-sm border-b border-white/10 px-4 sm:px-8 py-4">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={`/lineas/${id}`}
              aria-label="Volver a la línea"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-lg sm:text-2xl font-bold text-white truncate">
              Configuración — {line?.name ?? `Línea ${id}`}
            </h1>
          </div>

          <Link
            to={`/lineas/${id}/indicadores`}
            className="rounded-xl bg-tria-action hover:bg-tria-action-hover px-4 py-2 text-sm font-semibold text-white transition-colors"
          >
            Ver indicadores
          </Link>
        </div>
      </div>

      <main className="flex-1 px-4 sm:px-8 py-8">
        <Panel className="max-w-4xl mx-auto p-6 sm:p-8">
          {loading ? (
            <p className="text-center text-white/70 py-10">Cargando configuración...</p>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                <div>
                  <label
                    htmlFor="nominal-speed"
                    className="block text-xs font-semibold uppercase tracking-wider text-white/80 mb-1.5"
                  >
                    Velocidad nominal (botellas/min)
                  </label>
                  <input
                    id="nominal-speed"
                    type="number"
                    step="any"
                    min="0"
                    value={nominalSpeed}
                    onChange={(e) => {
                      setNominalSpeed(e.target.value);
                      setSavedNotice(false);
                    }}
                    placeholder="120"
                    className="w-full rounded-xl bg-white/10 border border-white/20 focus:border-tria-action px-3.5 py-2.5 text-white placeholder:text-white/40 focus:outline-none"
                  />
                  {errors.nominalSpeed && (
                    <p className="text-red-400 text-xs mt-1.5" role="alert">
                      {errors.nominalSpeed}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="cost-bottle"
                    className="block text-xs font-semibold uppercase tracking-wider text-white/80 mb-1.5"
                  >
                    Costo por botella (MXN)
                  </label>
                  <input
                    id="cost-bottle"
                    type="number"
                    step="0.01"
                    min="0"
                    value={costPerBottle}
                    onChange={(e) => {
                      setCostPerBottle(e.target.value);
                      setSavedNotice(false);
                    }}
                    placeholder="4.50"
                    className="w-full rounded-xl bg-white/10 border border-white/20 focus:border-tria-action px-3.5 py-2.5 text-white placeholder:text-white/40 focus:outline-none"
                  />
                  {errors.costPerBottle && (
                    <p className="text-red-400 text-xs mt-1.5" role="alert">
                      {errors.costPerBottle}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="stop-threshold"
                    className="block text-xs font-semibold uppercase tracking-wider text-white/80 mb-1.5"
                  >
                    Umbral de paro X (segundos)
                  </label>
                  <input
                    id="stop-threshold"
                    type="number"
                    step="1"
                    min="1"
                    value={stopThreshold}
                    onChange={(e) => {
                      setStopThreshold(e.target.value);
                      setSavedNotice(false);
                    }}
                    placeholder="30"
                    className="w-full rounded-xl bg-white/10 border border-white/20 focus:border-tria-action px-3.5 py-2.5 text-white placeholder:text-white/40 focus:outline-none"
                  />
                  {errors.stopThreshold && (
                    <p className="text-red-400 text-xs mt-1.5" role="alert">
                      {errors.stopThreshold}
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-white">
                      Horario de turnos
                    </h2>
                    <p className="text-xs text-white/65">
                      Los turnos pueden cruzar la medianoche (ej. 22:00 a 06:00).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSavedNotice(false);
                      setShifts((prev) => [...prev, createEmptyShift(prev.length)]);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-tria-action hover:bg-tria-action-hover px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    Agregar turno
                  </button>
                </div>

                {errors.shifts && (
                  <p className="text-red-400 text-xs" role="alert">
                    {errors.shifts}
                  </p>
                )}

                {shifts.length === 0 ? (
                  <p className="text-sm text-white/65 py-4 text-center rounded-xl bg-white/5">
                    Sin turnos configurados. Agrega al menos un turno.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {shifts.map((shift, idx) => (
                      <div
                        key={shift.id}
                        className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-5">
                            <label
                              htmlFor={`shift-name-${shift.id}`}
                              className="block text-xs text-white/75 mb-1"
                            >
                              Nombre del turno {idx + 1}
                            </label>
                            <input
                              id={`shift-name-${shift.id}`}
                              type="text"
                              value={shift.name}
                              onChange={(e) =>
                                handleShiftChange(shift.id, {
                                  name: e.target.value,
                                })
                              }
                              className="w-full rounded-lg bg-white/10 border border-white/20 px-3 py-2 text-sm text-white focus:outline-none focus:border-tria-action"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label
                              htmlFor={`shift-start-${shift.id}`}
                              className="block text-xs text-white/75 mb-1"
                            >
                              Inicio
                            </label>
                            <input
                              id={`shift-start-${shift.id}`}
                              type="time"
                              value={shift.startTime}
                              onChange={(e) =>
                                handleShiftChange(shift.id, {
                                  startTime: e.target.value,
                                })
                              }
                              className="w-full rounded-lg bg-white/10 border border-white/20 px-3 py-2 text-sm text-white focus:outline-none focus:border-tria-action"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label
                              htmlFor={`shift-end-${shift.id}`}
                              className="block text-xs text-white/75 mb-1"
                            >
                              Fin
                            </label>
                            <input
                              id={`shift-end-${shift.id}`}
                              type="time"
                              value={shift.endTime}
                              onChange={(e) =>
                                handleShiftChange(shift.id, {
                                  endTime: e.target.value,
                                })
                              }
                              className="w-full rounded-lg bg-white/10 border border-white/20 px-3 py-2 text-sm text-white focus:outline-none focus:border-tria-action"
                            />
                          </div>

                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setSavedNotice(false);
                                setShifts((prev) =>
                                  prev.filter((s) => s.id !== shift.id)
                                );
                              }}
                              aria-label={`Quitar ${shift.name}`}
                              className="p-2 rounded-lg text-red-300 hover:text-red-200 hover:bg-red-500/20 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {WEEKDAYS.map((day) => {
                            const selected = shift.days.includes(day.value);
                            return (
                              <button
                                key={day.value}
                                type="button"
                                onClick={() => handleToggleDay(shift.id, day.value)}
                                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                                  selected
                                    ? 'bg-tria-action text-white'
                                    : 'bg-white/10 text-white/65 hover:bg-white/20'
                                }`}
                              >
                                {day.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/10">
                <div>
                  {savedNotice && (
                    <span
                      role="status"
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-300"
                    >
                      <Check className="w-4 h-4" />
                      Cambios guardados
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-tria-arrow-bg hover:bg-tria-arrow-bg-hover disabled:opacity-60 px-6 py-2.5 text-sm font-bold text-tria-panel shadow transition-colors"
                >
                  {saving ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </form>
          )}
        </Panel>
      </main>
    </div>
  );
}

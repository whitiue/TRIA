import { format } from 'date-fns';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Download,
  Gauge,
  OctagonAlert,
  Settings,
  Timer,
  Trash2,
  UserCheck,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Header } from '../components/Header';
import { KpiCard } from '../components/KpiCard';
import { Panel } from '../components/Panel';
import { configService, linesService, metricsService } from '../services';
import {
  type AnalysisRange,
  type AnalysisRangePreset,
  DEFAULT_ENABLED_METRICS,
  type EnabledMetricsConfig,
  type Metrics,
  type ProductionLine,
} from '../types';

const PRESET_OPTIONS: Array<{ value: AnalysisRangePreset; label: string }> = [
  { value: 'last_hour', label: 'Última hora' },
  { value: 'current_shift', label: 'Turno actual' },
  { value: 'today', label: 'Hoy' },
  { value: 'custom', label: 'Personalizado' },
];

function formatNumber(value: number | null, decimals = 1, suffix = ''): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}${suffix}`;
}

function formatDuration(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds)) return '—';
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.round(totalSeconds % 60);
  if (mins === 0) return `${secs} s`;
  return `${mins} min ${String(secs).padStart(2, '0')} s`;
}

function formatTimeOnly(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : format(d, 'HH:mm:ss');
}

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : format(d, "yyyy-MM-dd'T'HH:mm");
}

export function Indicators() {
  const { id = '1' } = useParams<{ id: string }>();

  const [line, setLine] = useState<ProductionLine | null>(null);
  const [preset, setPreset] = useState<AnalysisRangePreset>('current_shift');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [enabledMetrics, setEnabledMetrics] = useState<EnabledMetricsConfig>(
    DEFAULT_ENABLED_METRICS
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadIndicators = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [lineData, resolvedRange, lineConfig] = await Promise.all([
        linesService.getLine(id),
        metricsService.getPresetRange(preset, id),
        configService.getConfig(id),
      ]);
      setLine(lineData);
      setEnabledMetrics({
        ...DEFAULT_ENABLED_METRICS,
        ...(lineConfig?.enabledMetrics ?? {}),
      });

      let activeRange: AnalysisRange = resolvedRange;
      if (preset === 'custom') {
        if (customStart && customEnd) {
          activeRange = {
            preset: 'custom',
            start: new Date(customStart).toISOString(),
            end: new Date(customEnd).toISOString(),
          };
        } else {
          setCustomStart(toDatetimeLocalValue(resolvedRange.start));
          setCustomEnd(toDatetimeLocalValue(resolvedRange.end));
        }
      }

      const data = await metricsService.getMetrics(id, activeRange);
      setMetrics(data);
    } catch {
      setError('No fue posible cargar los indicadores de la línea.');
    } finally {
      setLoading(false);
    }
  }, [id, preset, customStart, customEnd]);

  useEffect(() => {
    loadIndicators();
  }, [loadIndicators]);

  const handleExportCsv = () => {
    // TODO: Conectar exportación CSV completa desde el backend FastAPI
    if (!metrics) return;
    const rows = [
      ['Indicador', 'Valor'],
      ['Total botellas', String(metrics.totalBottles)],
      ['Botellas correctas', String(metrics.goodBottles)],
      ['Botellas defectuosas', String(metrics.defectiveBottles)],
      ['Capacidad (bot/min)', formatNumber(metrics.capacity.bottlesPerMin, 2)],
      ['Calidad (%)', formatNumber(metrics.qualityPercent, 2)],
      ['Desperdicio (MXN)', formatNumber(metrics.waste.costMxn, 2)],
      ['OEE (%)', formatNumber(metrics.oee.overallPercent, 2)],
      [
        'Latencia promedio alerta (s)',
        formatNumber(metrics.times.avgAlertLatencySeconds, 2),
      ],
      [
        'Tiempo de reacción promedio (s)',
        formatNumber(metrics.times.avgOperatorReactionSeconds, 2),
      ],
      ['Cantidad de paros', String(metrics.stops.count)],
    ];

    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tria-indicadores-linea-${id}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const configPath = `/lineas/${id}/configuracion`;
  const missingNominalOrShifts =
    metrics?.missingConfig.nominalSpeed || metrics?.missingConfig.shifts;
  const missingLabelNominalOrShifts = metrics?.missingConfig.nominalSpeed
    ? 'velocidad nominal'
    : metrics?.missingConfig.shifts
      ? 'turnos'
      : null;

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <div className="w-full bg-black/15 backdrop-blur-sm border-b border-white/10 px-4 sm:px-8 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={`/lineas/${id}`}
              aria-label="Volver a la línea"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-lg sm:text-2xl font-bold text-white truncate">
              Indicadores — {line?.name ?? `Línea ${id}`}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to={configPath}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 px-4 py-2 text-sm font-semibold text-white transition-colors"
            >
              <Settings className="w-4 h-4" />
              Configuración
            </Link>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!metrics}
              className="inline-flex items-center gap-1.5 rounded-xl bg-tria-action hover:bg-tria-action-hover disabled:opacity-50 px-4 py-2 text-sm font-semibold text-white shadow transition-colors"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
          </div>
        </div>
      </div>

      <main className="flex-1 px-4 sm:px-8 py-6">
        <div className="max-w-7xl mx-auto space-y-6">
          {/* Selector de rango */}
          <Panel className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex flex-wrap items-center rounded-xl bg-slate-950/45 border border-white/10 p-1 gap-1">
              {PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPreset(opt.value)}
                  className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                    preset === opt.value
                      ? 'bg-tria-action text-white shadow'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-2 text-white/80">
                  Inicio:
                  <input
                    type="datetime-local"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="rounded-lg bg-slate-950/50 border border-white/20 px-2.5 py-1.5 text-white"
                  />
                </label>
                <label className="flex items-center gap-2 text-white/80">
                  Fin:
                  <input
                    type="datetime-local"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="rounded-lg bg-slate-950/50 border border-white/20 px-2.5 py-1.5 text-white"
                  />
                </label>
              </div>
            )}
          </Panel>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-32 rounded-2xl bg-tria-panel/60 animate-pulse border border-white/10"
                />
              ))}
            </div>
          ) : error ? (
            <Panel className="p-8 text-center space-y-3">
              <p className="text-red-300 font-semibold">{error}</p>
              <button
                type="button"
                onClick={loadIndicators}
                className="rounded-xl bg-tria-action hover:bg-tria-action-hover px-5 py-2 text-sm font-semibold text-white"
              >
                Reintentar
              </button>
            </Panel>
          ) : !metrics || metrics.totalBottles === 0 ? (
            <Panel className="p-10 text-center space-y-3">
              <p className="text-lg font-semibold text-white/85">
                Aún no hay registros en este rango
              </p>
              {metrics?.missingConfig.nominalSpeed && (
                <Link
                  to={configPath}
                  className="inline-block text-sm font-semibold text-sky-300 underline"
                >
                  Configurar línea de producción
                </Link>
              )}
            </Panel>
          ) : (
            <>
              {/* Tarjetas KPI */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {enabledMetrics.capacity && (
                  <KpiCard
                    title="Capacidad"
                    icon={<Gauge className="w-4 h-4" />}
                    value={
                      metrics.capacity.bottlesPerMin !== null
                        ? `${formatNumber(metrics.capacity.bottlesPerMin, 1)} bot/min`
                        : '—'
                    }
                    subtitle={`${formatNumber(metrics.capacity.bottlesPerHour, 0)} bot/h · ${formatNumber(metrics.capacity.nominalPercent, 1)}% de la velocidad nominal`}
                    missingLabel={
                      missingNominalOrShifts ? missingLabelNominalOrShifts : null
                    }
                    configLink={configPath}
                  />
                )}

                {enabledMetrics.quality && (
                  <KpiCard
                    title="Calidad"
                    icon={<CheckCircle2 className="w-4 h-4" />}
                    value={formatNumber(metrics.qualityPercent, 2, '%')}
                    subtitle={`${metrics.goodBottles} correctas de ${metrics.totalBottles} totales`}
                  />
                )}

                {enabledMetrics.waste && (
                  <KpiCard
                    title="Desperdicio"
                    icon={<Trash2 className="w-4 h-4" />}
                    value={`${metrics.waste.defectiveCount} bot (${formatNumber(metrics.waste.defectivePercent, 2, '%')})`}
                    subtitle={
                      metrics.waste.costMxn !== null
                        ? `Costo: $${metrics.waste.costMxn.toFixed(2)} MXN`
                        : undefined
                    }
                    missingLabel={
                      metrics.missingConfig.costPerBottle ? 'costo por botella' : null
                    }
                    configLink={configPath}
                  />
                )}

                {enabledMetrics.oee && (
                  <KpiCard
                    title="OEE"
                    icon={<Activity className="w-4 h-4" />}
                    value={formatNumber(metrics.oee.overallPercent, 1, '%')}
                    missingLabel={
                      missingNominalOrShifts ? missingLabelNominalOrShifts : null
                    }
                    configLink={configPath}
                  >
                    <p className="text-xs text-white/75">
                      Disp: {formatNumber(metrics.oee.availabilityPercent, 1, '%')} ·
                      Rend: {formatNumber(metrics.oee.performancePercent, 1, '%')} ·
                      Cal: {formatNumber(metrics.oee.qualityPercent, 1, '%')}
                    </p>
                  </KpiCard>
                )}

                {enabledMetrics.capacity && (
                  <KpiCard
                    title="Ritmo de la línea"
                    icon={<Timer className="w-4 h-4" />}
                    value={formatNumber(metrics.times.avgPaceSeconds, 2, ' s')}
                    subtitle={`Máximo entre botellas: ${formatNumber(metrics.times.maxPaceSeconds, 1, ' s')}`}
                  />
                )}

                {enabledMetrics.times && (
                  <>
                    <KpiCard
                      title="Latencia de alerta"
                      icon={<Zap className="w-4 h-4" />}
                      value={formatNumber(
                        metrics.times.avgAlertLatencySeconds,
                        2,
                        ' s'
                      )}
                      subtitle={`Máximo: ${formatNumber(metrics.times.maxAlertLatencySeconds, 1, ' s')}`}
                    />

                    <KpiCard
                      title="Tiempo de reacción"
                      icon={<UserCheck className="w-4 h-4" />}
                      value={formatNumber(
                        metrics.times.avgOperatorReactionSeconds,
                        1,
                        ' s'
                      )}
                      subtitle={`${metrics.times.unattendedAlertsCount} alertas sin atender`}
                    />
                  </>
                )}

                {enabledMetrics.stops && (
                  <KpiCard
                    title="Paros en el rango"
                    icon={<OctagonAlert className="w-4 h-4" />}
                    value={String(metrics.stops.count)}
                    subtitle={`Total detenido: ${formatDuration(metrics.stops.totalSeconds)} · Más largo: ${formatDuration(metrics.stops.longestSeconds)}`}
                    missingLabel={
                      metrics.missingConfig.shifts
                        ? 'turnos'
                        : metrics.missingConfig.stopThreshold
                          ? 'umbral de paro'
                          : null
                    }
                    configLink={configPath}
                  />
                )}
              </div>

              {/* Gráficas */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {enabledMetrics.capacity && (
                  <Panel className="p-5 sm:p-6">
                    <h2 className="text-base font-bold text-white mb-4">
                      Botellas producidas por intervalo
                    </h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={metrics.charts.productionByInterval}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="rgba(255,255,255,0.1)"
                          />
                          <XAxis dataKey="label" stroke="#CBD5E1" fontSize={12} />
                          <YAxis stroke="#CBD5E1" fontSize={12} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#021F54',
                              borderColor: 'rgba(255,255,255,0.2)',
                              borderRadius: '12px',
                              color: '#ffffff',
                            }}
                            formatter={(val) => [
                              `${val ?? '—'} botellas`,
                              'Producción',
                            ]}
                          />
                          <Bar dataKey="bottles" fill="#2E86DE" radius={[6, 6, 0, 0]} />
                          {metrics.charts.productionByInterval[0]?.nominalTarget && (
                            <ReferenceLine
                              y={metrics.charts.productionByInterval[0].nominalTarget}
                              stroke="#5CB32E"
                              strokeDasharray="4 4"
                              label={{
                                value: 'Nominal',
                                fill: '#5CB32E',
                                fontSize: 11,
                              }}
                            />
                          )}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </Panel>
                )}

                {enabledMetrics.quality && (
                  <Panel className="p-5 sm:p-6">
                    <h2 className="text-base font-bold text-white mb-4">
                      Calidad en el tiempo (%)
                    </h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={metrics.charts.qualityOverTime}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="rgba(255,255,255,0.1)"
                          />
                          <XAxis dataKey="label" stroke="#CBD5E1" fontSize={12} />
                          <YAxis domain={[85, 100]} stroke="#CBD5E1" fontSize={12} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#021F54',
                              borderColor: 'rgba(255,255,255,0.2)',
                              borderRadius: '12px',
                              color: '#ffffff',
                            }}
                            formatter={(val) => [
                              val !== undefined ? `${Number(val).toFixed(2)}%` : '—',
                              'Calidad',
                            ]}
                          />
                          <Line
                            type="monotone"
                            dataKey="qualityPercent"
                            stroke="#5CB32E"
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                            connectNulls
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </Panel>
                )}

                {enabledMetrics.waste && (
                  <Panel className="p-5 sm:p-6 lg:col-span-2">
                    <h2 className="text-base font-bold text-white mb-4">
                      Defectos por tipo
                    </h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={metrics.charts.defectsByType}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="rgba(255,255,255,0.1)"
                          />
                          <XAxis dataKey="type" stroke="#CBD5E1" fontSize={12} />
                          <YAxis stroke="#CBD5E1" fontSize={12} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#021F54',
                              borderColor: 'rgba(255,255,255,0.2)',
                              borderRadius: '12px',
                              color: '#ffffff',
                            }}
                            formatter={(val) => [`${val ?? '—'} botellas`, 'Defectos']}
                          />
                          <Bar dataKey="count" fill="#FACC15" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </Panel>
                )}
              </div>

              {/* Tabla de paros */}
              {enabledMetrics.stops && (
                <Panel className="p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h2 className="text-base sm:text-lg font-bold text-white">
                      Paros registrados
                    </h2>
                    <p className="text-xs sm:text-sm text-white/75">
                      {metrics.stops.count} paros · Total:{' '}
                      {formatDuration(metrics.stops.totalSeconds)} · Más largo:{' '}
                      {formatDuration(metrics.stops.longestSeconds)}
                    </p>
                  </div>

                  {metrics.stops.items.length === 0 ? (
                    <p className="text-sm text-white/65 py-4 text-center">
                      No se detectaron paros en este rango.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-white/15 text-sky-200/75 text-xs uppercase">
                            <th className="py-2.5 pr-4">Inicio</th>
                            <th className="py-2.5 pr-4">Fin</th>
                            <th className="py-2.5">Duración</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                          {metrics.stops.items.map((stop) => (
                            <tr
                              key={stop.id}
                              className={`transition-colors ${
                                stop.ongoing ? 'bg-tria-rec/15' : 'hover:bg-white/5'
                              }`}
                            >
                              <td className="py-3 pr-4 tabular-nums font-medium">
                                {formatTimeOnly(stop.startedAt)}
                              </td>
                              <td className="py-3 pr-4 tabular-nums">
                                {stop.ongoing ? (
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-tria-rec text-white">
                                    En curso
                                  </span>
                                ) : (
                                  formatTimeOnly(stop.endedAt)
                                )}
                              </td>
                              <td className="py-3 tabular-nums font-semibold">
                                {formatDuration(stop.durationSeconds)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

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
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { useLineLiveRefresh } from '../hooks/useLineLiveRefresh';
import { formatMetricDuration, formatMetricNumber } from '../lib/metrics';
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

const CHART_TOOLTIP_STYLE = {
  backgroundColor: '#0D1117',
  borderColor: '#363E4B',
  borderRadius: '8px',
  color: '#E6EDF3',
  fontSize: '12px',
};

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
  const requestSeqRef = useRef(0);

  const loadIndicators = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++requestSeqRef.current;
      const silent = Boolean(options.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const [lineData, resolvedRange, lineConfig] = await Promise.all([
          silent ? Promise.resolve(undefined) : linesService.getLine(id),
          metricsService.getPresetRange(preset, id),
          configService.getConfig(id),
        ]);
        if (seq !== requestSeqRef.current) return;

        if (lineData !== undefined) {
          setLine(lineData);
        }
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
        if (seq !== requestSeqRef.current) return;
        setMetrics(data);
        setError(null);
      } catch {
        if (seq !== requestSeqRef.current) return;
        if (!silent) {
          setError('No fue posible cargar los indicadores de la línea.');
        }
      } finally {
        if (seq === requestSeqRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [id, preset, customStart, customEnd]
  );

  useEffect(() => {
    void loadIndicators({ silent: false });
  }, [loadIndicators]);

  const handleLiveUpdate = useCallback(() => {
    void loadIndicators({ silent: true });
  }, [loadIndicators]);

  useLineLiveRefresh(id, handleLiveUpdate);

  const handleExportCsv = () => {
    // TODO: Conectar exportación CSV completa desde el backend FastAPI
    if (!metrics) return;
    const rows = [
      ['Indicador', 'Valor'],
      ['Total botellas', String(metrics.totalBottles)],
      ['Botellas correctas', String(metrics.goodBottles)],
      ['Botellas defectuosas', String(metrics.defectiveBottles)],
      ['Capacidad (bot/min)', formatMetricNumber(metrics.capacity.bottlesPerMin, 2)],
      ['Calidad (%)', formatMetricNumber(metrics.qualityPercent, 2)],
      ['Desperdicio (MXN)', formatMetricNumber(metrics.waste.costMxn, 2)],
      ['OEE (%)', formatMetricNumber(metrics.oee.overallPercent, 2)],
      [
        'Latencia promedio alerta (s)',
        formatMetricNumber(metrics.times.avgAlertLatencySeconds, 2),
      ],
      [
        'Tiempo de reacción promedio (s)',
        formatMetricNumber(metrics.times.avgOperatorReactionSeconds, 2),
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

      <div className="w-full bg-tria-panel border-b border-tria-border px-4 sm:px-6 py-3.5 tria-ruler-top">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={`/lineas/${id}`}
              aria-label="Volver a la línea"
              className="p-2 rounded-md bg-tria-bg hover:bg-tria-elevated border border-tria-border text-tria-text transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-lg sm:text-xl font-bold text-tria-text truncate">
              Indicadores — {line?.name ?? `Línea ${id}`}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={configPath}
              className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <Settings className="w-4 h-4" />
              Configuración
            </Link>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!metrics}
              className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action disabled:opacity-50 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
          </div>
        </div>
      </div>

      <main className="flex-1 px-4 sm:px-6 py-6">
        <div className="max-w-[1600px] mx-auto space-y-5">
          {/* Barra de rango integrada sin caja redundante */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-tria-border pb-4">
            <div className="inline-flex flex-wrap items-center rounded-md bg-tria-panel border border-tria-border divide-x divide-tria-border overflow-hidden">
              {PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPreset(opt.value)}
                  className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
                    preset === opt.value
                      ? 'bg-tria-action/20 text-tria-logo-blue'
                      : 'text-tria-muted hover:text-tria-text hover:bg-tria-elevated/60'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-2 text-tria-muted">
                  Inicio:
                  <input
                    type="datetime-local"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="rounded-md bg-tria-panel border border-tria-border-strong px-2.5 py-1.5 text-tria-text tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                  />
                </label>
                <label className="flex items-center gap-2 text-tria-muted">
                  Fin:
                  <input
                    type="datetime-local"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="rounded-md bg-tria-panel border border-tria-border-strong px-2.5 py-1.5 text-tria-text tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                  />
                </label>
              </div>
            )}
          </div>

          {loading ? (
            <Panel className="overflow-hidden">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-tria-border">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-32 bg-tria-panel animate-pulse" />
                ))}
              </div>
            </Panel>
          ) : error ? (
            <Panel className="p-8 text-center space-y-3">
              <p className="text-[#FF7B72] font-semibold text-sm">{error}</p>
              <button
                type="button"
                onClick={() => void loadIndicators({ silent: false })}
                className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 px-5 py-2 text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors"
              >
                Reintentar
              </button>
            </Panel>
          ) : !metrics || metrics.totalBottles === 0 ? (
            <Panel className="p-10 text-center space-y-3">
              <p className="text-base font-semibold text-tria-text">
                Aún no hay registros en este rango
              </p>
              {metrics?.missingConfig.nominalSpeed && (
                <Link
                  to={configPath}
                  className="inline-block text-sm font-semibold text-tria-logo-blue underline underline-offset-4"
                >
                  Configurar línea de producción
                </Link>
              )}
            </Panel>
          ) : (
            <>
              {/* Tira primaria hairline con barras de progreso horizontales */}
              {(enabledMetrics.capacity ||
                enabledMetrics.quality ||
                enabledMetrics.waste ||
                enabledMetrics.oee) && (
                <Panel className="overflow-hidden">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-tria-border">
                    {enabledMetrics.capacity && (
                      <KpiCard
                        variant="strip"
                        title="Capacidad"
                        icon={<Gauge className="w-4 h-4" />}
                        value={
                          metrics.capacity.bottlesPerMin !== null
                            ? `${formatMetricNumber(metrics.capacity.bottlesPerMin, 1)} bot/min`
                            : '—'
                        }
                        meterPercent={metrics.capacity.nominalPercent}
                        meterColorClass="bg-tria-action"
                        subtitle={`${formatMetricNumber(metrics.capacity.bottlesPerHour, 0)} bot/h · ${formatMetricNumber(metrics.capacity.nominalPercent, 1)}% de la velocidad nominal`}
                        missingLabel={
                          missingNominalOrShifts ? missingLabelNominalOrShifts : null
                        }
                        configLink={configPath}
                      />
                    )}

                    {enabledMetrics.quality && (
                      <KpiCard
                        variant="strip"
                        title="Calidad"
                        icon={<CheckCircle2 className="w-4 h-4" />}
                        value={formatMetricNumber(metrics.qualityPercent, 2, '%')}
                        meterPercent={metrics.qualityPercent}
                        meterColorClass="bg-[#56D364]"
                        subtitle={`${metrics.goodBottles} correctas de ${metrics.totalBottles} totales`}
                      />
                    )}

                    {enabledMetrics.waste && (
                      <KpiCard
                        variant="strip"
                        title="Desperdicio"
                        icon={<Trash2 className="w-4 h-4" />}
                        value={`${metrics.waste.defectiveCount} bot (${formatMetricNumber(metrics.waste.defectivePercent, 2, '%')})`}
                        meterPercent={metrics.waste.defectivePercent}
                        meterColorClass="bg-tria-alert"
                        subtitle={
                          metrics.waste.costMxn !== null
                            ? `Costo: $${metrics.waste.costMxn.toFixed(2)} MXN`
                            : undefined
                        }
                        missingLabel={
                          metrics.missingConfig.costPerBottle
                            ? 'costo por botella'
                            : null
                        }
                        configLink={configPath}
                      />
                    )}

                    {enabledMetrics.oee && (
                      <KpiCard
                        variant="strip"
                        title="OEE"
                        icon={<Activity className="w-4 h-4" />}
                        value={formatMetricNumber(metrics.oee.overallPercent, 1, '%')}
                        meterPercent={metrics.oee.overallPercent}
                        meterColorClass="bg-tria-logo-blue"
                        missingLabel={
                          missingNominalOrShifts ? missingLabelNominalOrShifts : null
                        }
                        configLink={configPath}
                      >
                        <p className="text-xs text-tria-muted tabular-nums">
                          Disp:{' '}
                          {formatMetricNumber(metrics.oee.availabilityPercent, 1, '%')}{' '}
                          · Rend:{' '}
                          {formatMetricNumber(metrics.oee.performancePercent, 1, '%')} ·
                          Cal: {formatMetricNumber(metrics.oee.qualityPercent, 1, '%')}
                        </p>
                      </KpiCard>
                    )}
                  </div>
                </Panel>
              )}

              {/* Tira tabular de telemetría operativa: Ritmo, Latencia, Reacción y Paros */}
              {(enabledMetrics.capacity ||
                enabledMetrics.times ||
                enabledMetrics.stops) && (
                <Panel className="overflow-hidden tria-ruler-top">
                  <div className="px-5 py-3 border-b border-tria-border flex items-center justify-between gap-2 bg-tria-bg/50">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-tria-text">
                      Tiempos de línea y respuesta operativa
                    </h2>
                    <span className="text-[11px] text-tria-muted tabular-nums">
                      Resumen del rango seleccionado
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-tria-border">
                    <div className="divide-y divide-tria-border">
                      {enabledMetrics.capacity && (
                        <KpiCard
                          variant="row"
                          title="Ritmo de la línea"
                          icon={<Timer className="w-4 h-4" />}
                          value={formatMetricNumber(
                            metrics.times.avgPaceSeconds,
                            2,
                            ' s'
                          )}
                          subtitle={`Máximo entre botellas: ${formatMetricNumber(metrics.times.maxPaceSeconds, 1, ' s')}`}
                        />
                      )}

                      {enabledMetrics.times && (
                        <KpiCard
                          variant="row"
                          title="Latencia de alerta"
                          icon={<Zap className="w-4 h-4" />}
                          value={formatMetricNumber(
                            metrics.times.avgAlertLatencySeconds,
                            2,
                            ' s'
                          )}
                          subtitle={`Máximo: ${formatMetricNumber(metrics.times.maxAlertLatencySeconds, 1, ' s')}`}
                        />
                      )}
                    </div>

                    <div className="divide-y divide-tria-border border-t lg:border-t-0 border-tria-border">
                      {enabledMetrics.times && (
                        <KpiCard
                          variant="row"
                          title="Tiempo de reacción"
                          icon={<UserCheck className="w-4 h-4" />}
                          value={formatMetricNumber(
                            metrics.times.avgOperatorReactionSeconds,
                            1,
                            ' s'
                          )}
                          subtitle={`${metrics.times.unattendedAlertsCount} alertas sin atender`}
                        />
                      )}

                      {enabledMetrics.stops && (
                        <KpiCard
                          variant="row"
                          title="Paros en el rango"
                          icon={<OctagonAlert className="w-4 h-4" />}
                          value={String(metrics.stops.count)}
                          subtitle={`Total detenido: ${formatMetricDuration(metrics.stops.totalSeconds)} · Más largo: ${formatMetricDuration(metrics.stops.longestSeconds)}`}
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
                  </div>
                </Panel>
              )}

              {/* Gráficas con cabecera ruler 1px */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {enabledMetrics.capacity && (
                  <Panel className="p-5 tria-ruler-top">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-tria-text mb-4">
                      Botellas producidas por intervalo
                    </h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={metrics.charts.productionByInterval}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#262C36" />
                          <XAxis dataKey="label" stroke="#8B949E" fontSize={12} />
                          <YAxis
                            stroke="#8B949E"
                            fontSize={12}
                            domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]}
                          />
                          <Tooltip
                            contentStyle={CHART_TOOLTIP_STYLE}
                            formatter={(val) => [
                              `${val ?? '—'} botellas`,
                              'Producción',
                            ]}
                          />
                          <Bar dataKey="bottles" fill="#2F80ED" radius={[4, 4, 0, 0]} />
                          {metrics.charts.productionByInterval[0]?.nominalTarget && (
                            <ReferenceLine
                              y={metrics.charts.productionByInterval[0].nominalTarget}
                              stroke="#56D364"
                              strokeDasharray="4 4"
                              label={{
                                value: 'Nominal',
                                fill: '#56D364',
                                fontSize: 11,
                                position: 'insideTopRight',
                                dy: -14,
                              }}
                            />
                          )}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </Panel>
                )}

                {enabledMetrics.quality && (
                  <Panel className="p-5 tria-ruler-top">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-tria-text mb-4">
                      Calidad en el tiempo (%)
                    </h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={metrics.charts.qualityOverTime}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#262C36" />
                          <XAxis dataKey="label" stroke="#8B949E" fontSize={12} />
                          <YAxis domain={[85, 100]} stroke="#8B949E" fontSize={12} />
                          <Tooltip
                            contentStyle={CHART_TOOLTIP_STYLE}
                            formatter={(val) => [
                              val !== undefined ? `${Number(val).toFixed(2)}%` : '—',
                              'Calidad',
                            ]}
                          />
                          <Line
                            type="monotone"
                            dataKey="qualityPercent"
                            stroke="#56D364"
                            strokeWidth={2}
                            dot={{ r: 3, fill: '#56D364' }}
                            connectNulls
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </Panel>
                )}

                {enabledMetrics.waste && (
                  <Panel className="p-5 lg:col-span-2 tria-ruler-top">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-tria-text mb-4">
                      Defectos por tipo
                    </h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={metrics.charts.defectsByType}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#262C36" />
                          <XAxis dataKey="type" stroke="#8B949E" fontSize={12} />
                          <YAxis stroke="#8B949E" fontSize={12} />
                          <Tooltip
                            contentStyle={CHART_TOOLTIP_STYLE}
                            formatter={(val) => [`${val ?? '—'} botellas`, 'Defectos']}
                          />
                          <Bar dataKey="count" fill="#E3B341" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </Panel>
                )}
              </div>

              {/* Tabla de paros */}
              {enabledMetrics.stops && (
                <Panel className="p-5 tria-ruler-top">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-tria-border">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-tria-text">
                      Paros registrados
                    </h2>
                    <p className="text-xs sm:text-sm text-tria-muted tabular-nums">
                      {metrics.stops.count} paros · Total:{' '}
                      {formatMetricDuration(metrics.stops.totalSeconds)} · Más largo:{' '}
                      {formatMetricDuration(metrics.stops.longestSeconds)}
                    </p>
                  </div>

                  {metrics.stops.items.length === 0 ? (
                    <p className="text-sm text-tria-muted py-4 text-center">
                      No se detectaron paros en este rango.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-tria-border text-tria-muted text-xs uppercase tracking-wider">
                            <th className="py-2.5 pr-4">Inicio</th>
                            <th className="py-2.5 pr-4">Fin</th>
                            <th className="py-2.5">Duración</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-tria-border">
                          {metrics.stops.items.map((stop) => (
                            <tr
                              key={stop.id}
                              className={`transition-colors ${
                                stop.ongoing
                                  ? 'bg-tria-rec/10'
                                  : 'hover:bg-tria-elevated/60'
                              }`}
                            >
                              <td className="py-3 pr-4 tabular-nums font-medium text-tria-text">
                                {formatTimeOnly(stop.startedAt)}
                              </td>
                              <td className="py-3 pr-4 tabular-nums text-tria-text">
                                {stop.ongoing ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-tria-rec/15 text-[#FF7B72] border border-tria-rec/40">
                                    En curso
                                  </span>
                                ) : (
                                  formatTimeOnly(stop.endedAt)
                                )}
                              </td>
                              <td className="py-3 tabular-nums font-semibold text-tria-text">
                                {formatMetricDuration(stop.durationSeconds)}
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

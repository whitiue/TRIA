import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Gauge,
  OctagonAlert,
  Timer,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLineLiveRefresh } from '../hooks/useLineLiveRefresh';
import { formatMetricDuration, formatMetricNumber } from '../lib/metrics';
import { configService, metricsService } from '../services';
import {
  DEFAULT_ENABLED_METRICS,
  type EnabledMetricsConfig,
  type Metrics,
} from '../types';
import { Panel } from './Panel';

type SummaryPreset = 'today' | 'current_shift';

interface LineMetricsSummaryProps {
  lineId: string;
  refreshTrigger?: number;
}

const GRID_COLS_BY_COUNT: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
};

interface MetricTile {
  key: keyof EnabledMetricsConfig;
  label: string;
  value: string;
  subtitle: string;
  accentClass: string;
  icon: JSX.Element;
}

function buildMetricTiles(
  metrics: Metrics,
  enabled: EnabledMetricsConfig
): MetricTile[] {
  const tiles: MetricTile[] = [];

  if (enabled.quality) {
    tiles.push({
      key: 'quality',
      label: 'Calidad',
      value: formatMetricNumber(metrics.qualityPercent, 1, '%'),
      subtitle: `${metrics.goodBottles} buenas · ${metrics.totalBottles} totales`,
      accentClass: 'text-[#56D364]',
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-[#56D364]" />,
    });
  }

  if (enabled.capacity) {
    tiles.push({
      key: 'capacity',
      label: 'Capacidad',
      value:
        metrics.capacity.bottlesPerMin !== null
          ? `${formatMetricNumber(metrics.capacity.bottlesPerMin, 1)} bot/min`
          : '—',
      subtitle: `Nominal: ${formatMetricNumber(metrics.capacity.nominalPercent, 1, '%')}`,
      accentClass: 'text-tria-text',
      icon: <Gauge className="w-3.5 h-3.5 text-tria-logo-blue" />,
    });
  }

  if (enabled.waste) {
    tiles.push({
      key: 'waste',
      label: 'Desperdicio',
      value:
        metrics.waste.costMxn !== null
          ? `$${metrics.waste.costMxn.toFixed(2)} MXN`
          : '—',
      subtitle: `${metrics.waste.defectiveCount} def. (${formatMetricNumber(metrics.waste.defectivePercent, 1, '%')})`,
      accentClass:
        metrics.waste.defectiveCount > 0 ? 'text-tria-alert' : 'text-tria-text',
      icon: <Trash2 className="w-3.5 h-3.5 text-tria-alert" />,
    });
  }

  if (enabled.oee) {
    tiles.push({
      key: 'oee',
      label: 'OEE',
      value: formatMetricNumber(metrics.oee.overallPercent, 1, '%'),
      subtitle: `D ${formatMetricNumber(metrics.oee.availabilityPercent, 0, '%')} · R ${formatMetricNumber(metrics.oee.performancePercent, 0, '%')} · C ${formatMetricNumber(metrics.oee.qualityPercent, 0, '%')}`,
      accentClass: 'text-tria-logo-blue',
      icon: <Activity className="w-3.5 h-3.5 text-tria-logo-blue" />,
    });
  }

  if (enabled.stops) {
    tiles.push({
      key: 'stops',
      label: 'Paros',
      value: String(metrics.stops.count),
      subtitle: metrics.stops.ongoingStop
        ? `En curso · Total ${formatMetricDuration(metrics.stops.totalSeconds)}`
        : `Total ${formatMetricDuration(metrics.stops.totalSeconds)}`,
      accentClass: metrics.stops.ongoingStop ? 'text-[#FF7B72]' : 'text-tria-text',
      icon: <OctagonAlert className="w-3.5 h-3.5 text-tria-alert" />,
    });
  }

  if (enabled.times) {
    tiles.push({
      key: 'times',
      label: 'Tiempos',
      value: formatMetricNumber(metrics.times.avgAlertLatencySeconds, 1, ' s'),
      subtitle: `Ritmo ${formatMetricNumber(metrics.times.avgPaceSeconds, 1, ' s')} · ${metrics.times.unattendedAlertsCount} sin atender`,
      accentClass: 'text-tria-text',
      icon: <Timer className="w-3.5 h-3.5 text-tria-logo-blue" />,
    });
  }

  return tiles;
}

function getMissingConfigLabels(
  metrics: Metrics,
  enabled: EnabledMetricsConfig
): string[] {
  const missing: string[] = [];
  if (metrics.missingConfig.shifts) missing.push('turnos');
  if (metrics.missingConfig.nominalSpeed) missing.push('velocidad nominal');
  if (enabled.waste && metrics.missingConfig.costPerBottle) {
    missing.push('costo por botella');
  }
  if (enabled.stops && metrics.missingConfig.stopThreshold) {
    missing.push('umbral de paro');
  }
  return missing;
}

export function LineMetricsSummary({
  lineId,
  refreshTrigger = 0,
}: LineMetricsSummaryProps) {
  const [preset, setPreset] = useState<SummaryPreset>('today');
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [enabledMetrics, setEnabledMetrics] = useState<EnabledMetricsConfig>(
    DEFAULT_ENABLED_METRICS
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const loadSummary = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++requestSeqRef.current;
      if (!options.silent) {
        setLoading(true);
        setError(null);
      }

      try {
        const [range, lineConfig] = await Promise.all([
          metricsService.getPresetRange(preset, lineId),
          configService.getConfig(lineId),
        ]);
        const nextMetrics = await metricsService.getMetrics(lineId, range);

        if (seq !== requestSeqRef.current) return;
        setEnabledMetrics({
          ...DEFAULT_ENABLED_METRICS,
          ...(lineConfig?.enabledMetrics ?? {}),
        });
        setMetrics(nextMetrics);
        setError(null);
      } catch {
        if (seq !== requestSeqRef.current) return;
        if (!options.silent) {
          setError('No se pudo cargar el resumen de métricas.');
        }
      } finally {
        if (seq === requestSeqRef.current && !options.silent) {
          setLoading(false);
        }
      }
    },
    [lineId, preset]
  );

  useEffect(() => {
    void loadSummary({ silent: false });
  }, [loadSummary]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      void loadSummary({ silent: true });
    }
  }, [refreshTrigger, loadSummary]);

  const handleLiveUpdate = useCallback(() => {
    void loadSummary({ silent: true });
  }, [loadSummary]);

  useLineLiveRefresh(lineId, handleLiveUpdate);

  const tiles = metrics ? buildMetricTiles(metrics, enabledMetrics) : [];
  const missingLabels = metrics ? getMissingConfigLabels(metrics, enabledMetrics) : [];
  const gridColsClass = GRID_COLS_BY_COUNT[tiles.length] ?? 'grid-cols-1';
  const configPath = `/lineas/${lineId}/configuracion`;
  const indicatorsPath = `/lineas/${lineId}/indicadores`;

  return (
    <Panel
      aria-label="Resumen de métricas en vivo de la línea"
      className="overflow-hidden divide-y divide-tria-border tria-ruler-top"
    >
      {/* Cabecera */}
      <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <BarChart3 className="w-4 h-4 text-tria-logo-blue shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold tracking-wider uppercase text-tria-text">
            Métricas en vivo
          </h2>
          {metrics && (
            <span className="px-2 py-0.5 rounded bg-tria-bg border border-tria-border text-[11px] font-semibold text-tria-muted tabular-nums">
              {metrics.totalBottles} bot · {metrics.defectiveBottles} def.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Rango de métricas en resumen"
            className="inline-flex items-center rounded-md bg-tria-bg border border-tria-border divide-x divide-tria-border overflow-hidden"
          >
            {(
              [
                { value: 'today', label: 'Hoy' },
                { value: 'current_shift', label: 'Turno actual' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={preset === opt.value}
                onClick={() => setPreset(opt.value)}
                className={`px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
                  preset === opt.value
                    ? 'bg-tria-action/20 text-tria-logo-blue'
                    : 'text-tria-muted hover:text-tria-text hover:bg-tria-elevated/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Link
            to={indicatorsPath}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-tria-logo-blue hover:text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded"
          >
            <span>Ver indicadores completos</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Contenido de métricas habilitadas */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-px bg-tria-border">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-24 bg-tria-panel animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span role="alert" className="text-[#FF7B72] font-semibold">
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadSummary({ silent: false })}
            className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 px-3 py-1.5 text-xs font-semibold text-tria-logo-blue hover:text-white transition-colors"
          >
            Reintentar
          </button>
        </div>
      ) : tiles.length === 0 ? (
        <div className="px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-tria-muted">
          <span>
            No hay métricas visibles habilitadas en la personalización de esta línea.
          </span>
          <Link
            to={configPath}
            className="font-semibold text-tria-logo-blue hover:text-tria-text underline underline-offset-4"
          >
            Personalizar métricas
          </Link>
        </div>
      ) : (
        <div className={`grid ${gridColsClass} gap-px bg-tria-border`}>
          {tiles.map((tile) => (
            <article
              key={tile.key}
              aria-label={tile.label}
              className="px-4 py-3.5 bg-tria-panel hover:bg-tria-elevated/40 transition-colors flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
                  {tile.label}
                </p>
                <span aria-hidden="true">{tile.icon}</span>
              </div>
              <p
                className={`text-lg sm:text-xl font-bold tabular-nums tracking-tight ${tile.accentClass}`}
              >
                {tile.value}
              </p>
              <p className="text-[11px] text-tria-muted tabular-nums leading-snug">
                {tile.subtitle}
              </p>
            </article>
          ))}
        </div>
      )}

      {/* Aviso discreto si falta configurar turnos, velocidad nominal u otro parámetro */}
      {!loading && !error && missingLabels.length > 0 && (
        <div className="px-4 sm:px-5 py-2.5 bg-tria-alert/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-tria-alert">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Falta configurar <strong>{missingLabels.join(', ')}</strong> para
              completar el cálculo de indicadores.
            </span>
          </div>
          <Link
            to={configPath}
            className="font-semibold text-tria-logo-blue hover:text-tria-text underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded"
          >
            Ir a configuración
          </Link>
        </div>
      )}
    </Panel>
  );
}

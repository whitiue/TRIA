import { AlertTriangle, BarChart2, CheckCircle2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { systemService } from '../services';
import type {
  DatasetCategoryKey,
  DetectorMetaResponse,
  ModelEvalCategoryMetric,
} from '../types';
import { ModelFolderControls } from './ModelFolderControls';

const CATEGORY_INFO: Array<{
  key: DatasetCategoryKey;
  label: string;
  dot: string;
}> = [
  { key: 'good', label: 'Buena (good)', dot: 'bg-[#56D364]' },
  { key: 'mal_estado', label: 'Mal estado', dot: 'bg-tria-alert' },
  { key: 'sin_tapa', label: 'Sin tapa', dot: 'bg-tria-rec' },
  { key: 'sin_sello', label: 'Sin sello', dot: 'bg-[#D2A8FF]' },
  { key: 'poco_liquido', label: 'Poco líquido', dot: 'bg-[#F0883E]' },
  { key: 'nulo_liquido', label: 'Nulo líquido', dot: 'bg-[#FF7B72]' },
];

function formatPercent(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${(val * 100).toFixed(1)}%`;
}

function formatScoreRange(metric?: ModelEvalCategoryMetric): string {
  if (
    !metric ||
    metric.score_min === null ||
    metric.score_mean === null ||
    metric.score_max === null
  ) {
    return '—';
  }
  return `${metric.score_min.toFixed(2)} / ${metric.score_mean.toFixed(2)} / ${metric.score_max.toFixed(2)}`;
}

function formatTrainedAt(iso: string | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('es-MX', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

interface ModelEvalPanelProps {
  refreshTrigger?: number;
}

export function ModelEvalPanel({ refreshTrigger = 0 }: ModelEvalPanelProps) {
  const [data, setData] = useState<DetectorMetaResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMeta = useCallback(async () => {
    setLoading(true);
    try {
      const res = await systemService.getDetectorMeta();
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta, refreshTrigger]);

  const meta = data?.meta ?? null;
  const evalMetrics = meta?.eval_metrics;
  const goodEval = evalMetrics?.good_eval;
  const overall = evalMetrics?.overall;
  const byCategory = evalMetrics?.by_category ?? {};
  const matrix = evalMetrics?.confusion_matrix;

  const trainCounts = data?.dataset_counts?.train ?? meta?.train_counts;
  const evalCounts = data?.dataset_counts?.eval ?? meta?.eval_counts;

  const missingGaps = CATEGORY_INFO.flatMap((cat) => {
    const tr = trainCounts?.[cat.key] ?? 0;
    const ev = evalCounts?.[cat.key] ?? 0;
    const issues: string[] = [];
    if (tr === 0) issues.push(`${cat.label} sin fotos de aprendizaje`);
    if (ev === 0) issues.push(`${cat.label} sin fotos de prueba`);
    return issues;
  });

  const activeThreshold =
    meta?.calibrated_threshold ?? meta?.suggested_threshold ?? data?.threshold ?? 0.5;

  return (
    <section
      aria-label="Resultados de evaluación del modelo en Modo Dev"
      className="rounded-lg bg-tria-panel border border-tria-dev/45 overflow-hidden divide-y divide-tria-border"
    >
      {/* Cabecera */}
      <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <BarChart2 className="w-4 h-4 text-tria-dev shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold text-tria-text tracking-wider uppercase">
            RESULTADOS DEL MODELO (EXAMEN)
          </h2>
          <span className="px-1.5 py-0.5 rounded bg-tria-dev/15 border border-tria-dev/40 text-[10px] font-bold uppercase tracking-wider text-tria-dev">
            Dev Mode
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {meta && (
            <span className="text-xs text-tria-muted tabular-nums">
              Último ajuste:{' '}
              <strong className="text-tria-text">
                {formatTrainedAt(meta.trained_at)}
              </strong>
              {meta.device_used ? ` · ${meta.device_used.toUpperCase()}` : ''}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadMeta()}
            disabled={loading}
            aria-label="Actualizar resultados del modelo"
            className="inline-flex items-center gap-1.5 rounded-md bg-tria-bg hover:bg-tria-elevated border border-tria-border px-2.5 py-1.5 text-xs font-semibold text-tria-muted hover:text-tria-text disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* Franja resumen */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-tria-border">
        <div className="px-4 py-3 bg-tria-bg/90">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            Detector activo
          </p>
          <div className="mt-1 flex items-center gap-2 tabular-nums">
            <span
              className={`px-2 py-0.5 rounded border text-xs font-bold uppercase ${
                data?.detector_type === 'onnx'
                  ? 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
                  : 'bg-tria-alert/15 border-tria-alert/40 text-tria-alert'
              }`}
            >
              {data ? data.detector_type : 'sin conexión'}
            </span>
            <span className="text-xs text-tria-muted">
              Umbral{' '}
              <strong className="text-tria-text">{activeThreshold.toFixed(2)}</strong>
            </span>
          </div>
        </div>

        <div className="px-4 py-3 bg-tria-bg/90">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            Falsos positivos (buenas)
          </p>
          <p className="mt-1 text-sm font-bold text-tria-text tabular-nums">
            {goodEval && goodEval.total > 0
              ? `${goodEval.false_positives} / ${goodEval.total} (${formatPercent(goodEval.false_positive_rate)})`
              : 'Sin muestras en eval/good'}
          </p>
        </div>

        <div className="px-4 py-3 bg-tria-bg/90">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            Detección de anomalías
          </p>
          <p className="mt-1 text-sm font-bold text-tria-text tabular-nums">
            {formatPercent(overall?.anomaly_recall_defects)}
          </p>
        </div>

        <div className="px-4 py-3 bg-tria-bg/90">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            Exactitud multiclase
          </p>
          <p className="mt-1 text-sm font-bold text-tria-text tabular-nums">
            {formatPercent(overall?.classification_accuracy)}
          </p>
        </div>
      </div>

      {/* Aviso si el modelo ONNX está faltando y opera en modo seguro */}
      {data?.fallback_active && data.warning && (
        <div className="px-4 sm:px-5 py-3 bg-tria-alert/10 flex items-start gap-2.5 text-xs text-tria-alert">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{data.warning}</span>
        </div>
      )}

      {/* Controles rápidos de carpeta models/ y recarga */}
      <div className="px-4 sm:px-5 py-3 bg-tria-bg/40">
        <ModelFolderControls compact onModelChanged={() => void loadMeta()} />
      </div>

      {/* Estado vacío cuando todavía no se genera model_meta.json */}
      {!loading && (!data || !data.available) && (
        <div className="px-4 sm:px-5 py-4 bg-tria-bg/30 text-xs text-tria-muted flex flex-wrap items-center justify-between gap-2">
          <span>
            {data
              ? 'Aún no hay resultados en models/model_meta.json. Completa las fotos faltantes y ejecuta el comando python train.py en la PC.'
              : 'Conecta el backend FastAPI local para leer models/model_meta.json y el conteo en tiempo real del dataset.'}
          </span>
          {data && (
            <span className="px-2 py-0.5 rounded bg-tria-bg border border-tria-border text-tria-logo-blue font-semibold">
              {data.meta_path}
            </span>
          )}
        </div>
      )}

      {/* Aviso de clases sin fotos suficientes */}
      {data && missingGaps.length > 0 && (
        <div className="px-4 sm:px-5 py-3 bg-tria-alert/10 flex items-start gap-2.5 text-xs text-tria-alert">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              Clases incompletas detectadas ({missingGaps.length} pendientes):
            </p>
            <p className="text-tria-text/85">{missingGaps.join(' · ')}</p>
          </div>
        </div>
      )}

      {/* Desglose por categoría */}
      {(data || meta) && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-tria-border bg-tria-bg/60 text-[11px] uppercase tracking-wider text-tria-muted">
                <th className="px-4 py-2.5 font-semibold">Categoría</th>
                <th className="px-3 py-2.5 font-semibold text-right">Aprendizaje</th>
                <th className="px-3 py-2.5 font-semibold text-right">Prueba</th>
                <th className="px-3 py-2.5 font-semibold text-right">
                  Recall anomalía
                </th>
                <th className="px-3 py-2.5 font-semibold text-right">Recall clase</th>
                <th className="px-3 py-2.5 font-semibold text-right">
                  Score (mín / prom / máx)
                </th>
                <th className="px-4 py-2.5 font-semibold text-right">Cobertura</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-tria-border">
              {CATEGORY_INFO.map((cat) => {
                const trCount = trainCounts?.[cat.key] ?? 0;
                const evCount = evalCounts?.[cat.key] ?? 0;
                const catMetric = byCategory[cat.key];
                const isComplete = trCount > 0 && evCount > 0;
                const statusText =
                  trCount === 0 && evCount === 0
                    ? 'Sin fotos'
                    : trCount === 0
                      ? 'Falta aprender'
                      : evCount === 0
                        ? 'Falta prueba'
                        : 'Completa';

                return (
                  <tr
                    key={cat.key}
                    className="hover:bg-tria-elevated/40 transition-colors"
                  >
                    <td className="px-4 py-2.5 font-semibold text-tria-text whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${cat.dot}`} />
                        {cat.label}
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums font-semibold ${
                        trCount === 0 ? 'text-[#FF7B72]' : 'text-tria-text'
                      }`}
                    >
                      {trCount}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums font-semibold ${
                        evCount === 0 ? 'text-tria-alert' : 'text-tria-text'
                      }`}
                    >
                      {evCount}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-tria-text">
                      {formatPercent(catMetric?.recall_anomaly)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-tria-text">
                      {formatPercent(catMetric?.recall_exact)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-tria-muted whitespace-nowrap">
                      {formatScoreRange(catMetric)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 border text-[11px] font-semibold ${
                          isComplete
                            ? 'bg-tria-arrow-bg/10 border-tria-arrow-bg/35 text-[#56D364]'
                            : trCount === 0 && evCount === 0
                              ? 'bg-tria-rec/10 border-tria-rec/35 text-[#FF7B72]'
                              : 'bg-tria-alert/15 border-tria-alert/35 text-tria-alert'
                        }`}
                      >
                        {isComplete && <CheckCircle2 className="w-3 h-3" />}
                        {statusText}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Matriz de confusión */}
      {matrix && (overall?.eval_total ?? 0) > 0 && (
        <div className="p-4 sm:p-5 space-y-3 bg-tria-bg/25">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-tria-text">
              Matriz de confusión (Real vs. Predicho)
            </h3>
            <span className="text-xs text-tria-muted tabular-nums">
              Muestras evaluadas:{' '}
              <strong className="text-tria-text">{overall?.eval_total ?? 0}</strong>
            </span>
          </div>

          <div className="overflow-x-auto rounded-md border border-tria-border">
            <table className="w-full text-center border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-tria-border bg-tria-bg text-[11px] text-tria-muted">
                  <th className="px-3 py-2 text-left font-semibold border-r border-tria-border">
                    Real \ Predicho
                  </th>
                  {matrix.col_display_labels.map((colLabel, idx) => (
                    <th
                      key={matrix.col_labels[idx]}
                      className="px-3 py-2 font-semibold whitespace-nowrap"
                    >
                      {colLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-tria-border">
                {matrix.row_display_labels.map((rowLabel, rIdx) => {
                  const rowKey = matrix.row_labels[rIdx];
                  const rowValues = matrix.matrix[rIdx] ?? [];
                  return (
                    <tr key={rowKey} className="bg-tria-panel">
                      <th className="px-3 py-2 text-left font-semibold text-tria-text border-r border-tria-border whitespace-nowrap">
                        {rowLabel}
                      </th>
                      {rowValues.map((count, cIdx) => {
                        const colKey = matrix.col_labels[cIdx];
                        const isDiag = rowKey === colKey;
                        const cellClass =
                          count === 0
                            ? 'text-tria-muted/45'
                            : isDiag
                              ? 'bg-tria-arrow-bg/15 text-[#56D364] font-bold'
                              : 'bg-tria-alert/15 text-tria-alert font-semibold';
                        return (
                          <td
                            key={`${rowKey}-${colKey}`}
                            className={`px-3 py-2 ${cellClass}`}
                          >
                            {count}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

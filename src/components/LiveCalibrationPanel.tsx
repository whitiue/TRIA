import {
  Activity,
  CheckCircle2,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { systemService } from '../services';
import type { BottleDetectionEvent, DetectorMetaResponse } from '../types';

const MAX_RECENT_BOTTLES = 15;

interface LiveCalibrationPanelProps {
  lineId: string;
  onThresholdUpdated?: () => void;
}

function clampThreshold(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, Math.round(value * 10000) / 10000));
}

function formatThreshold(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value.toFixed(2);
}

function formatBottleTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function LiveCalibrationPanel({
  lineId,
  onThresholdUpdated,
}: LiveCalibrationPanelProps) {
  const [meta, setMeta] = useState<DetectorMetaResponse | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [activeThreshold, setActiveThreshold] = useState<number>(0.5);
  const [suggestedThreshold, setSuggestedThreshold] = useState<number | null>(null);
  const [calibratedThreshold, setCalibratedThreshold] = useState<number | null>(null);
  const [draftThreshold, setDraftThreshold] = useState<number>(0.5);
  const [draftInput, setDraftInput] = useState<string>('0.50');
  const [recentBottles, setRecentBottles] = useState<BottleDetectionEvent[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  const syncDraft = useCallback((value: number) => {
    const clamped = clampThreshold(value);
    setDraftThreshold(clamped);
    setDraftInput(clamped.toFixed(2));
  }, []);

  const loadDetectorState = useCallback(async () => {
    setLoadingMeta(true);
    try {
      const res = await systemService.getDetectorMeta();
      setMeta(res);
      if (res) {
        const suggested =
          res.suggested_threshold ?? res.meta?.suggested_threshold ?? null;
        const calibrated =
          res.calibrated_threshold ?? res.meta?.calibrated_threshold ?? null;
        const resolved = clampThreshold(
          calibrated ?? res.threshold ?? suggested ?? 0.5
        );
        setSuggestedThreshold(suggested);
        setCalibratedThreshold(calibrated);
        setActiveThreshold(resolved);
        syncDraft(resolved);
      }
    } finally {
      setLoadingMeta(false);
    }
  }, [syncDraft]);

  useEffect(() => {
    void loadDetectorState();
  }, [loadDetectorState]);

  useEffect(() => {
    setRecentBottles([]);
    const unsubscribe = systemService.subscribeBottleDetections(lineId, (bottle) => {
      setRecentBottles((prev) => {
        const deduped = prev.filter((item) => item.id !== bottle.id);
        return [bottle, ...deduped].slice(0, MAX_RECENT_BOTTLES);
      });
    });
    return () => {
      unsubscribe();
    };
  }, [lineId]);

  const handleSliderChange = (raw: string) => {
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed)) {
      syncDraft(parsed);
      setFeedback(null);
    }
  };

  const handleNumberInputChange = (raw: string) => {
    setDraftInput(raw);
    setFeedback(null);
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
      setDraftThreshold(clampThreshold(parsed));
    }
  };

  const handleNumberInputBlur = () => {
    const parsed = Number.parseFloat(draftInput);
    if (Number.isFinite(parsed)) {
      syncDraft(parsed);
    } else {
      setDraftInput(draftThreshold.toFixed(2));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await systemService.updateDetectorThreshold(draftThreshold);
      setActiveThreshold(res.threshold);
      setCalibratedThreshold(res.calibrated_threshold);
      setSuggestedThreshold(res.suggested_threshold);
      syncDraft(res.threshold);
      setFeedback({
        kind: 'success',
        message: `Umbral calibrado guardado en ${res.threshold.toFixed(2)} (activo en caliente).`,
      });
      onThresholdUpdated?.();
    } catch (err) {
      setFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo guardar el umbral calibrado.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await systemService.updateDetectorThreshold(null);
      setActiveThreshold(res.threshold);
      setCalibratedThreshold(res.calibrated_threshold);
      setSuggestedThreshold(res.suggested_threshold);
      syncDraft(res.threshold);
      setFeedback({
        kind: 'success',
        message: `Umbral restablecido al sugerido (${res.threshold.toFixed(2)}).`,
      });
      onThresholdUpdated?.();
    } catch (err) {
      setFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo restablecer el umbral sugerido.',
      });
    } finally {
      setSaving(false);
    }
  };

  const latestBottle = recentBottles[0] ?? null;
  const latestScorePct = latestBottle
    ? Math.min(100, Math.max(0, latestBottle.score * 100))
    : 0;
  const draftMarkerPct = Math.min(100, Math.max(0, draftThreshold * 100));
  const activeMarkerPct = Math.min(100, Math.max(0, activeThreshold * 100));
  const latestDraftIsDefect = latestBottle
    ? latestBottle.score >= draftThreshold
    : false;

  const previewDefectCount = recentBottles.filter(
    (b) => b.score >= draftThreshold
  ).length;
  const previewGoodCount = recentBottles.length - previewDefectCount;
  const flippedCount = recentBottles.filter(
    (b) => b.score >= draftThreshold !== (b.status === 'defectuosa')
  ).length;

  return (
    <section
      aria-label="Calibración en vivo del umbral en Modo Dev"
      className="rounded-lg bg-tria-panel border border-tria-dev/45 overflow-hidden divide-y divide-tria-border"
    >
      {/* Cabecera */}
      <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SlidersHorizontal className="w-4 h-4 text-tria-dev shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold text-tria-text tracking-wider uppercase">
            CALIBRACIÓN EN VIVO DEL UMBRAL
          </h2>
          <span className="px-1.5 py-0.5 rounded bg-tria-dev/15 border border-tria-dev/40 text-[10px] font-bold uppercase tracking-wider text-tria-dev">
            Dev Mode
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-tria-muted tabular-nums">
          <span>
            Perfil:{' '}
            <strong className="text-tria-text">
              {meta?.active_profile ?? 'default'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Detector:{' '}
            <strong className="text-tria-text uppercase">
              {meta?.detector_type ?? 'mock'}
            </strong>
          </span>
        </div>
      </div>

      {/* Franja de umbrales */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-tria-border">
        <div className="px-4 py-3 bg-tria-bg/90">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            Umbral activo en línea
          </p>
          <p className="mt-1 text-sm font-bold text-tria-text tabular-nums">
            {formatThreshold(activeThreshold)}
          </p>
        </div>

        <div className="px-4 py-3 bg-tria-bg/90">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            Umbral sugerido (examen)
          </p>
          <p className="mt-1 text-sm font-bold text-tria-text tabular-nums">
            {formatThreshold(suggestedThreshold)}
          </p>
        </div>

        <div className="px-4 py-3 bg-tria-bg/90">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            Estado calibrado
          </p>
          <p className="mt-1 text-sm font-bold tabular-nums">
            {calibratedThreshold !== null ? (
              <span className="text-[#56D364]">
                Personalizado ({formatThreshold(calibratedThreshold)})
              </span>
            ) : (
              <span className="text-tria-muted">Sin calibrar (usa sugerido)</span>
            )}
          </p>
        </div>
      </div>

      {/* Score en vivo + controles del umbral */}
      <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Bloque de score en vivo */}
        <div className="lg:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
              <Activity className="w-3.5 h-3.5 text-tria-logo-blue" />
              Última botella en vivo
            </span>
            {latestBottle && (
              <span className="text-xs text-tria-muted tabular-nums">
                {formatBottleTime(latestBottle.timestamp)}
              </span>
            )}
          </div>

          {latestBottle ? (
            <div className="rounded-md bg-tria-bg border border-tria-border p-3.5 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs text-tria-muted">Score:</span>
                  <span className="text-2xl font-bold text-tria-text tabular-nums">
                    {latestBottle.score.toFixed(3)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-xs font-semibold ${
                      latestBottle.status === 'defectuosa'
                        ? 'bg-tria-rec/15 border-tria-rec/40 text-[#FF7B72]'
                        : 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
                    }`}
                  >
                    {latestBottle.status === 'defectuosa'
                      ? `Defecto${latestBottle.defectType ? `: ${latestBottle.defectType}` : ''}`
                      : 'Buena'}
                  </span>
                  {latestDraftIsDefect !== (latestBottle.status === 'defectuosa') && (
                    <span className="px-2 py-0.5 rounded border border-tria-logo-blue/45 bg-tria-action/15 text-xs font-semibold text-tria-logo-blue">
                      Con {draftThreshold.toFixed(2)}:{' '}
                      {latestDraftIsDefect ? 'Defecto' : 'Buena'}
                    </span>
                  )}
                </div>
              </div>

              {/* Barra visual Score vs Umbral */}
              <div className="space-y-1.5">
                <div className="relative h-3 rounded-full bg-tria-elevated border border-tria-border overflow-visible">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      latestDraftIsDefect ? 'bg-tria-rec' : 'bg-[#56D364]'
                    }`}
                    style={{ width: `${latestScorePct}%` }}
                  />
                  {Math.abs(activeThreshold - draftThreshold) >= 0.005 && (
                    <div
                      title={`Umbral activo: ${activeThreshold.toFixed(2)}`}
                      className="absolute -top-1 -bottom-1 w-0.5 bg-tria-muted/80"
                      style={{ left: `${activeMarkerPct}%` }}
                    />
                  )}
                  <div
                    title={`Umbral borrador: ${draftThreshold.toFixed(2)}`}
                    className="absolute -top-1.5 -bottom-1.5 w-0.5 bg-tria-logo-blue"
                    style={{ left: `${draftMarkerPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-tria-muted tabular-nums">
                  <span>0.00 (Buena)</span>
                  <span className="text-tria-logo-blue font-semibold">
                    Corte borrador: {draftThreshold.toFixed(2)}
                  </span>
                  <span>1.00 (Anomalía)</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-md bg-tria-bg border border-tria-border p-4 space-y-3">
              <p className="text-xs text-tria-muted">
                Esperando eventos en vivo (
                <code className="text-tria-text">bottle_detected</code>). Pasa una
                botella frente a la cámara o simula una alerta para ver su score aquí.
              </p>
              <div className="space-y-1">
                <div className="relative h-2.5 rounded-full bg-tria-elevated border border-tria-border">
                  <div
                    className="absolute -top-1 -bottom-1 w-0.5 bg-tria-logo-blue"
                    style={{ left: `${draftMarkerPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-tria-muted tabular-nums">
                  <span>0.00</span>
                  <span className="text-tria-logo-blue font-semibold">
                    Corte actual: {draftThreshold.toFixed(2)}
                  </span>
                  <span>1.00</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Controles slider + numérico + acciones */}
        <div className="lg:col-span-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="calibration-threshold-slider"
              className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted"
            >
              Ajuste de umbral (0.00 – 1.00)
            </label>
            <span className="text-xs text-tria-muted tabular-nums">
              Borrador:{' '}
              <strong className="text-tria-logo-blue">
                {draftThreshold.toFixed(2)}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <input
              id="calibration-threshold-slider"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={draftThreshold}
              onChange={(e) => handleSliderChange(e.target.value)}
              disabled={saving}
              aria-label="Control deslizante de umbral"
              className="flex-1 accent-[#2F80ED] cursor-pointer disabled:opacity-50"
            />
            <input
              id="calibration-threshold-number"
              type="number"
              min="0"
              max="1"
              step="0.01"
              value={draftInput}
              onChange={(e) => handleNumberInputChange(e.target.value)}
              onBlur={handleNumberInputBlur}
              disabled={saving}
              aria-label="Valor numérico de umbral"
              className="w-24 rounded-md bg-tria-bg border border-tria-border-strong px-2.5 py-1.5 text-sm font-semibold text-tria-text text-right tabular-nums focus:outline-none focus:border-tria-logo-blue focus:ring-2 focus:ring-tria-logo-blue/30 disabled:opacity-50"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || loadingMeta}
              className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action px-3.5 py-2 text-xs font-semibold text-tria-logo-blue hover:text-white disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar umbral calibrado</span>
            </button>

            <button
              type="button"
              onClick={() => void handleReset()}
              disabled={saving || loadingMeta}
              className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-3.5 py-2 text-xs font-semibold text-tria-text disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restablecer al sugerido</span>
            </button>
          </div>

          {feedback && (
            <div
              role={feedback.kind === 'error' ? 'alert' : 'status'}
              className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
                feedback.kind === 'error'
                  ? 'bg-tria-rec/10 border-tria-rec/40 text-[#FF7B72]'
                  : 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
              }`}
            >
              {feedback.kind === 'success' && (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}
        </div>
      </div>

      {/* Historial reciente de botellas (últimas 15) */}
      <div className="bg-tria-bg/25">
        <div className="px-4 sm:px-5 py-2.5 border-b border-tria-border flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold uppercase tracking-wider text-tria-text">
            Historial reciente ({recentBottles.length}/{MAX_RECENT_BOTTLES})
          </span>
          {recentBottles.length > 0 && (
            <span className="text-tria-muted tabular-nums">
              Vista previa con {draftThreshold.toFixed(2)}:{' '}
              <strong className="text-[#56D364]">{previewGoodCount} buenas</strong> ·{' '}
              <strong className="text-[#FF7B72]">{previewDefectCount} defectos</strong>
              {flippedCount > 0 && (
                <span className="text-tria-logo-blue font-semibold">
                  {' '}
                  ({flippedCount} cambian)
                </span>
              )}
            </span>
          )}
        </div>

        {recentBottles.length === 0 ? (
          <div className="px-4 sm:px-5 py-4 text-xs text-tria-muted">
            Sin botellas recibidas en esta sesión aún.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-tria-border bg-tria-bg/60 text-[11px] uppercase tracking-wider text-tria-muted">
                  <th className="px-4 py-2 font-semibold">Hora</th>
                  <th className="px-3 py-2 font-semibold text-right">Score</th>
                  <th className="px-3 py-2 font-semibold">Resultado real</th>
                  <th className="px-4 py-2 font-semibold">
                    Con borrador ({draftThreshold.toFixed(2)})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-tria-border">
                {recentBottles.map((bottle) => {
                  const previewIsDefect = bottle.score >= draftThreshold;
                  const realIsDefect = bottle.status === 'defectuosa';
                  const changed = previewIsDefect !== realIsDefect;
                  return (
                    <tr
                      key={bottle.id}
                      className="hover:bg-tria-elevated/40 transition-colors"
                    >
                      <td className="px-4 py-2 text-tria-muted whitespace-nowrap">
                        {formatBottleTime(bottle.timestamp)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-tria-text whitespace-nowrap">
                        {bottle.score.toFixed(3)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${
                            realIsDefect
                              ? 'bg-tria-rec/15 border-tria-rec/40 text-[#FF7B72]'
                              : 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
                          }`}
                        >
                          {realIsDefect ? (bottle.defectType ?? 'Defecto') : 'Buena'}
                        </span>
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${
                            previewIsDefect
                              ? 'bg-tria-rec/15 border-tria-rec/40 text-[#FF7B72]'
                              : 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
                          }`}
                        >
                          {previewIsDefect ? 'Defecto' : 'Buena'}
                        </span>
                        {changed && (
                          <span className="ml-2 text-[11px] font-semibold text-tria-logo-blue">
                            (cambia)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

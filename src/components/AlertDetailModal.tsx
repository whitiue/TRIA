import { format } from 'date-fns';
import { CheckCircle2, ImageIcon, X } from 'lucide-react';
import type { Alert } from '../types';

interface AlertDetailModalProps {
  alert: Alert | null;
  lineName: string;
  onClose: () => void;
  onMarkAsAttended: (alertId: string) => Promise<void>;
}

function formatIsoTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : format(date, 'HH:mm:ss');
}

function formatDiffSeconds(startIso?: string, endIso?: string): string {
  if (!startIso || !endIso) return '—';
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return '—';
  const seconds = Math.max(0, Math.round((endMs - startMs) / 1000));
  return `${seconds} s`;
}

export function AlertDetailModal({
  alert,
  lineName,
  onClose,
  onMarkAsAttended,
}: AlertDetailModalProps) {
  if (!alert) return null;

  const isAttended = alert.status === 'atendida';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alert-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-tria-panel border border-white/20 shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 bg-slate-950/30 border-b border-white/10">
          <h2 id="alert-modal-title" className="text-lg font-bold text-white">
            Detalle de alerta
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle"
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="relative w-full aspect-video rounded-xl bg-slate-950/90 border border-white/15 flex flex-col items-center justify-center gap-2 text-white/60 overflow-hidden">
            {alert.snapshotUrl ? (
              <img
                src={alert.snapshotUrl}
                alt={`Captura: ${alert.type}`}
                className="w-full h-full object-contain"
              />
            ) : (
              <>
                <span className="absolute top-2.5 left-2.5 w-3 h-3 border-t-2 border-l-2 border-white/25" />
                <span className="absolute top-2.5 right-2.5 w-3 h-3 border-t-2 border-r-2 border-white/25" />
                <span className="absolute bottom-2.5 left-2.5 w-3 h-3 border-b-2 border-l-2 border-white/25" />
                <span className="absolute bottom-2.5 right-2.5 w-3 h-3 border-b-2 border-r-2 border-white/25" />
                <ImageIcon className="w-10 h-10 text-white/35" />
                <span className="text-sm font-medium">Captura de la botella</span>
              </>
            )}
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
              <dt className="text-white/60 text-xs">Tipo de defecto</dt>
              <dd className="font-semibold text-white mt-0.5">{alert.type}</dd>
            </div>
            <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
              <dt className="text-white/60 text-xs">Línea</dt>
              <dd className="font-semibold text-white mt-0.5">{lineName}</dd>
            </div>
            <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
              <dt className="text-white/60 text-xs">Hora de detección</dt>
              <dd className="font-semibold text-white mt-0.5 tabular-nums">
                {formatIsoTime(alert.detectedAt)}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
              <dt className="text-white/60 text-xs">Hora de alerta</dt>
              <dd className="font-semibold text-white mt-0.5 tabular-nums">
                {formatIsoTime(alert.alertedAt)}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
              <dt className="text-white/60 text-xs">Latencia de alerta</dt>
              <dd className="font-semibold text-sky-300 mt-0.5 tabular-nums">
                {formatDiffSeconds(alert.detectedAt, alert.alertedAt)}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
              <dt className="text-white/60 text-xs">Estado</dt>
              <dd className="mt-0.5">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                    isAttended
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/25'
                      : 'bg-tria-alert/20 text-tria-alert border border-tria-alert/30'
                  }`}
                >
                  {isAttended ? 'Atendida' : 'Nueva'}
                </span>
              </dd>
            </div>

            {isAttended && alert.attendedAt && (
              <>
                <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
                  <dt className="text-white/60 text-xs">Hora de atención</dt>
                  <dd className="font-semibold text-white mt-0.5 tabular-nums">
                    {formatIsoTime(alert.attendedAt)}
                  </dd>
                </div>
                <div className="rounded-xl bg-slate-950/35 border border-white/10 px-4 py-3">
                  <dt className="text-white/60 text-xs">Tiempo de reacción</dt>
                  <dd className="font-semibold text-emerald-300 mt-0.5 tabular-nums">
                    {formatDiffSeconds(alert.alertedAt, alert.attendedAt)}
                  </dd>
                </div>
              </>
            )}
          </dl>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-white/80 hover:bg-white/10 transition-colors"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={isAttended}
              onClick={() => onMarkAsAttended(alert.id)}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                isAttended
                  ? 'bg-emerald-600/30 text-emerald-200 cursor-not-allowed'
                  : 'bg-tria-arrow-bg hover:bg-tria-arrow-bg-hover text-tria-panel font-bold shadow'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {isAttended ? 'Atendida' : 'Marcar como atendida'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

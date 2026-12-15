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
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alert-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-tria-panel border border-tria-border-strong overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-3.5 bg-tria-bg border-b border-tria-border">
          <h2 id="alert-modal-title" className="text-base font-bold text-tria-text">
            Detalle de alerta
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle"
            className="p-1.5 rounded-md text-tria-muted hover:text-tria-text hover:bg-tria-elevated transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative w-full aspect-video rounded-lg bg-[#090C10] border border-tria-border flex flex-col items-center justify-center gap-2 text-tria-muted overflow-hidden">
            {alert.snapshotUrl ? (
              <img
                src={alert.snapshotUrl}
                alt={`Captura: ${alert.type}`}
                className="w-full h-full object-contain"
              />
            ) : (
              <>
                <span className="absolute top-2.5 left-2.5 w-3 h-3 border-t-2 border-l-2 border-tria-border-strong" />
                <span className="absolute top-2.5 right-2.5 w-3 h-3 border-t-2 border-r-2 border-tria-border-strong" />
                <span className="absolute bottom-2.5 left-2.5 w-3 h-3 border-b-2 border-l-2 border-tria-border-strong" />
                <span className="absolute bottom-2.5 right-2.5 w-3 h-3 border-b-2 border-r-2 border-tria-border-strong" />
                <ImageIcon className="w-9 h-9 text-tria-muted/60" />
                <span className="text-xs font-medium">Captura de la botella</span>
              </>
            )}
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
            <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
              <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                Tipo de defecto
              </dt>
              <dd className="font-semibold text-tria-text mt-0.5">{alert.type}</dd>
            </div>
            <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
              <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                Línea
              </dt>
              <dd className="font-semibold text-tria-text mt-0.5">{lineName}</dd>
            </div>
            <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
              <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                Hora de detección
              </dt>
              <dd className="font-semibold text-tria-text mt-0.5 tabular-nums">
                {formatIsoTime(alert.detectedAt)}
              </dd>
            </div>
            <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
              <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                Hora de alerta
              </dt>
              <dd className="font-semibold text-tria-text mt-0.5 tabular-nums">
                {formatIsoTime(alert.alertedAt)}
              </dd>
            </div>
            <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
              <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                Latencia de alerta
              </dt>
              <dd className="font-semibold text-tria-logo-blue mt-0.5 tabular-nums">
                {formatDiffSeconds(alert.detectedAt, alert.alertedAt)}
              </dd>
            </div>
            <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
              <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                Estado
              </dt>
              <dd className="mt-1">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border ${
                    isAttended
                      ? 'bg-tria-arrow-bg/10 text-[#56D364] border-tria-arrow-bg/35'
                      : 'bg-tria-alert/15 text-tria-alert border-tria-alert/35'
                  }`}
                >
                  {isAttended ? 'Atendida' : 'Nueva'}
                </span>
              </dd>
            </div>

            {isAttended && alert.attendedAt && (
              <>
                <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
                  <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                    Hora de atención
                  </dt>
                  <dd className="font-semibold text-tria-text mt-0.5 tabular-nums">
                    {formatIsoTime(alert.attendedAt)}
                  </dd>
                </div>
                <div className="rounded-lg bg-tria-bg border border-tria-border px-3.5 py-2.5">
                  <dt className="text-tria-muted text-[11px] uppercase tracking-wider">
                    Tiempo de reacción
                  </dt>
                  <dd className="font-semibold text-[#56D364] mt-0.5 tabular-nums">
                    {formatDiffSeconds(alert.alertedAt, alert.attendedAt)}
                  </dd>
                </div>
              </>
            )}
          </dl>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-tria-border">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-tria-muted hover:text-tria-text hover:bg-tria-elevated border border-tria-border transition-colors"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={isAttended}
              onClick={() => onMarkAsAttended(alert.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                isAttended
                  ? 'bg-tria-arrow-bg/10 border-tria-arrow-bg/30 text-[#56D364] cursor-not-allowed'
                  : 'bg-tria-action hover:bg-tria-action-hover border-tria-action text-white'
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

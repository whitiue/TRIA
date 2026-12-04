import { AlertTriangle, Check, ChevronRight } from 'lucide-react';
import type { Alert } from '../types';

interface AlertItemProps {
  alert: Alert;
  isHighlighted?: boolean;
  showChevron?: boolean;
  onInspect?: (alert: Alert) => void;
  onMarkAttended?: (alertId: string) => void;
}

export function AlertItem({
  alert,
  isHighlighted = false,
  showChevron = false,
  onInspect,
  onMarkAttended,
}: AlertItemProps) {
  const isNew = alert.status === 'nueva';

  return (
    <div
      className={`group flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 border transition-all ${
        isNew
          ? 'bg-slate-950/45 border-l-4 border-l-tria-alert border-white/15 hover:bg-slate-950/65'
          : 'bg-white/5 border-white/10 hover:bg-white/10'
      } ${isHighlighted ? 'animate-alert-in ring-1 ring-tria-alert/60' : ''}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            isNew ? 'bg-tria-alert/15' : 'bg-white/10'
          }`}
        >
          <AlertTriangle
            className={`w-4 h-4 ${isNew ? 'text-tria-alert' : 'text-white/45'}`}
          />
        </div>
        <p className="text-sm font-medium text-white truncate">
          {alert.type}:{' '}
          <span className="font-bold tabular-nums text-sky-200">
            {alert.operationTime}
          </span>
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span
          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
            isNew
              ? 'bg-tria-alert/20 text-tria-alert border border-tria-alert/30'
              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/25'
          }`}
        >
          {isNew ? 'Nueva' : 'Atendida'}
        </span>

        {isNew && onMarkAttended && (
          <button
            type="button"
            onClick={() => onMarkAttended(alert.id)}
            className="inline-flex items-center gap-1 rounded-lg bg-tria-arrow-bg hover:bg-tria-arrow-bg-hover px-2.5 py-1 text-xs font-bold text-tria-panel shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-white/50"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.75]" />
            Atendida
          </button>
        )}

        {showChevron && onInspect && (
          <button
            type="button"
            onClick={() => onInspect(alert)}
            aria-label={`Ver detalle de ${alert.type}`}
            className="w-8 h-8 rounded-full bg-tria-action hover:bg-tria-action-hover flex items-center justify-center text-white shadow-sm transition-transform group-hover:translate-x-0.5 focus:outline-none focus:ring-2 focus:ring-white/50"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

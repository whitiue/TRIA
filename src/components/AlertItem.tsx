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
      className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 border transition-colors ${
        isNew ? 'bg-white/10 border-tria-alert/40' : 'bg-white/5 border-white/10'
      } ${isHighlighted ? 'animate-alert-in' : ''}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <AlertTriangle
          className={`w-4 h-4 shrink-0 ${isNew ? 'text-tria-alert' : 'text-white/45'}`}
        />
        <p className="text-sm font-medium text-white truncate">
          {alert.type}:{' '}
          <span className="font-semibold tabular-nums text-white/95">
            {alert.operationTime}
          </span>
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span
          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
            isNew
              ? 'bg-tria-alert/20 text-tria-alert'
              : 'bg-emerald-500/20 text-emerald-300'
          }`}
        >
          {isNew ? 'Nueva' : 'Atendida'}
        </span>

        {isNew && onMarkAttended && (
          <button
            type="button"
            onClick={() => onMarkAttended(alert.id)}
            className="inline-flex items-center gap-1 rounded-lg bg-tria-arrow-bg hover:bg-tria-arrow-bg-hover px-2.5 py-1 text-xs font-bold text-tria-panel transition-colors focus:outline-none focus:ring-2 focus:ring-white/50"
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
            className="w-8 h-8 rounded-full bg-tria-action hover:bg-tria-action-hover flex items-center justify-center text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/50"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

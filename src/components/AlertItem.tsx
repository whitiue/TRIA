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
      className={`group flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 transition-colors ${
        isNew
          ? 'bg-tria-alert/[0.05] hover:bg-tria-elevated'
          : 'bg-tria-panel hover:bg-tria-elevated/70'
      } ${isHighlighted ? 'animate-alert-in ring-1 ring-inset ring-tria-alert/60' : ''}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1 basis-44">
        <div
          className={`w-7 h-7 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
            isNew
              ? 'bg-tria-alert/10 border-tria-alert/35 text-tria-alert'
              : 'bg-tria-bg border-tria-border text-tria-muted'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
        </div>
        <p className="text-xs sm:text-sm font-medium text-tria-text leading-snug">
          {alert.type}:{' '}
          <span className="font-bold tabular-nums text-tria-logo-blue whitespace-nowrap">
            {alert.operationTime}
          </span>
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0 ml-auto">
        <span
          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
            isNew
              ? 'bg-tria-alert/15 text-tria-alert border-tria-alert/35'
              : 'bg-tria-arrow-bg/10 text-[#56D364] border-tria-arrow-bg/30'
          }`}
        >
          {isNew ? 'Nueva' : 'Atendida'}
        </span>

        {isNew && onMarkAttended && (
          <button
            type="button"
            onClick={() => onMarkAttended(alert.id)}
            className="inline-flex items-center gap-1 rounded-md bg-tria-arrow-bg/15 hover:bg-tria-arrow-bg/25 border border-tria-arrow-bg/45 px-2.5 py-1 text-xs font-semibold text-[#56D364] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            Atendida
          </button>
        )}

        {showChevron && onInspect && (
          <button
            type="button"
            onClick={() => onInspect(alert)}
            aria-label={`Ver detalle de ${alert.type}`}
            className="w-7 h-7 rounded-md bg-tria-bg hover:bg-tria-action/20 border border-tria-border-strong hover:border-tria-logo-blue/70 flex items-center justify-center text-tria-muted hover:text-tria-logo-blue transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
          >
            <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          </button>
        )}
      </div>
    </div>
  );
}

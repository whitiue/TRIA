import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface KpiCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon?: ReactNode;
  missingLabel?: string | null;
  configLink?: string;
  variant?: 'strip' | 'row';
  meterPercent?: number | null;
  meterColorClass?: string;
  children?: ReactNode;
}

export function KpiCard({
  title,
  value,
  subtitle,
  icon,
  missingLabel,
  configLink,
  variant = 'strip',
  meterPercent = null,
  meterColorClass = 'bg-tria-action',
  children,
}: KpiCardProps) {
  const clampedMeter =
    meterPercent !== null && Number.isFinite(meterPercent)
      ? Math.max(0, Math.min(100, meterPercent))
      : null;

  if (variant === 'row') {
    return (
      <article
        aria-label={title}
        className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-tria-elevated/60 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          {icon && (
            <span className="text-tria-logo-blue shrink-0" aria-hidden="true">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-tria-text">{title}</p>
            {missingLabel ? (
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <span className="text-xs font-semibold text-tria-alert">
                  Falta configurar {missingLabel}
                </span>
                {configLink && (
                  <Link
                    to={configLink}
                    className="text-xs font-semibold text-tria-logo-blue hover:text-tria-text underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded"
                  >
                    Ir a configuración
                  </Link>
                )}
              </div>
            ) : (
              subtitle && (
                <p className="text-xs text-tria-muted tabular-nums mt-0.5">
                  {subtitle}
                </p>
              )
            )}
          </div>
        </div>

        {!missingLabel && (
          <div className="text-right shrink-0 ml-auto">
            <p className="text-lg sm:text-xl font-bold text-tria-text tabular-nums tracking-tight">
              {value}
            </p>
            {children}
          </div>
        )}
      </article>
    );
  }

  return (
    <article
      aria-label={title}
      className="p-5 flex flex-col justify-between gap-2.5 bg-tria-panel hover:bg-tria-elevated/40 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
          {title}
        </p>
        {icon && (
          <span className="text-tria-muted/80 shrink-0" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>

      {missingLabel ? (
        <div className="space-y-2 py-1">
          <p className="text-sm font-semibold text-tria-alert">
            Falta configurar {missingLabel}
          </p>
          {configLink && (
            <Link
              to={configLink}
              className="inline-block text-xs font-semibold text-tria-logo-blue hover:text-tria-text underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded"
            >
              Ir a configuración
            </Link>
          )}
        </div>
      ) : (
        <>
          <p className="text-2xl sm:text-3xl font-bold text-tria-text tabular-nums tracking-tight">
            {value}
          </p>

          {clampedMeter !== null && (
            <div className="h-1.5 w-full rounded-full bg-tria-bg overflow-hidden border border-tria-border/70">
              <div
                className={`h-full rounded-full ${meterColorClass}`}
                style={{ width: `${clampedMeter}%` }}
              />
            </div>
          )}

          {subtitle && (
            <p className="text-xs text-tria-muted leading-relaxed tabular-nums">
              {subtitle}
            </p>
          )}
          {children}
        </>
      )}
    </article>
  );
}

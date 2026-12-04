import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface KpiCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon?: ReactNode;
  missingLabel?: string | null;
  configLink?: string;
  children?: ReactNode;
}

export function KpiCard({
  title,
  value,
  subtitle,
  icon,
  missingLabel,
  configLink,
  children,
}: KpiCardProps) {
  return (
    <article
      aria-label={title}
      className="rounded-2xl bg-tria-panel/95 backdrop-blur-md border border-white/15 p-5 shadow-xl shadow-black/25 flex flex-col justify-between gap-2.5 hover:border-white/25 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-sky-200/75">
          {title}
        </p>
        {icon && (
          <span className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-sky-300 shrink-0">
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
              className="inline-block text-xs font-semibold text-sky-300 hover:text-white underline underline-offset-2"
            >
              Ir a configuración
            </Link>
          )}
        </div>
      ) : (
        <>
          <p className="text-2xl sm:text-3xl font-bold text-white tabular-nums tracking-tight">
            {value}
          </p>
          {subtitle && (
            <p className="text-xs text-white/75 leading-relaxed">{subtitle}</p>
          )}
          {children}
        </>
      )}
    </article>
  );
}

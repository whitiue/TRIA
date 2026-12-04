import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface KpiCardProps {
  title: string;
  value: string;
  subtitle?: string;
  missingLabel?: string | null;
  configLink?: string;
  children?: ReactNode;
}

export function KpiCard({
  title,
  value,
  subtitle,
  missingLabel,
  configLink,
  children,
}: KpiCardProps) {
  return (
    <article
      aria-label={title}
      className="rounded-2xl bg-tria-panel border border-white/10 p-5 shadow-lg flex flex-col justify-between gap-2"
    >
      <p className="text-xs font-semibold uppercase tracking-wider text-white/70">
        {title}
      </p>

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
          <p className="text-2xl sm:text-3xl font-bold text-white tabular-nums">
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

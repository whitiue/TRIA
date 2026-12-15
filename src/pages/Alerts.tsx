import { AlertTriangle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertDetailModal } from '../components/AlertDetailModal';
import { AlertItem } from '../components/AlertItem';
import { Header } from '../components/Header';
import { Panel } from '../components/Panel';
import { linesService } from '../services';
import { useAlertsStore } from '../store/useAlertsStore';
import type { Alert, ProductionLine } from '../types';

const MAX_RENDERED_ALERTS = 60;
type AlertFilter = 'nueva' | 'atendida' | 'todas';

export function Alerts() {
  const alerts = useAlertsStore((s) => s.alerts);
  const loading = useAlertsStore((s) => s.loading);
  const activeLineId = useAlertsStore((s) => s.activeLineId);
  const fetchAlerts = useAlertsStore((s) => s.fetchAlerts);
  const markAsAttended = useAlertsStore((s) => s.markAsAttended);

  const [lines, setLines] = useState<ProductionLine[]>([]);
  const [filter, setFilter] = useState<AlertFilter>('nueva');
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);

  const targetLineId = activeLineId ?? '1';

  useEffect(() => {
    fetchAlerts(targetLineId);
    linesService.getLines().then(setLines);
  }, [fetchAlerts, targetLineId]);

  const lineNameById = useMemo(() => {
    const map = new Map<string, string>();
    lines.forEach((l) => map.set(l.id, l.name));
    return map;
  }, [lines]);

  const counts = useMemo(() => {
    let nueva = 0;
    let atendida = 0;
    for (const a of alerts) {
      if (a.status === 'nueva') nueva++;
      else atendida++;
    }
    return { nueva, atendida, todas: alerts.length };
  }, [alerts]);

  const filteredAlerts = useMemo(() => {
    if (filter === 'todas') return alerts;
    return alerts.filter((a) => a.status === filter);
  }, [alerts, filter]);

  const visibleAlerts = useMemo(
    () => filteredAlerts.slice(0, MAX_RENDERED_ALERTS),
    [filteredAlerts]
  );

  const selectedAlert: Alert | null = useMemo(
    () => alerts.find((a) => a.id === selectedAlertId) ?? null,
    [alerts, selectedAlertId]
  );

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <div className="w-full bg-tria-panel border-b border-tria-border px-4 sm:px-6 py-3.5 tria-ruler-top">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to={`/lineas/${targetLineId}`}
              className="inline-flex items-center gap-2 rounded-md bg-tria-bg hover:bg-tria-elevated border border-tria-border px-3 py-1.5 text-xs sm:text-sm font-semibold text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver a la línea
            </Link>

            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-tria-alert shrink-0" />
              <h1 className="text-lg sm:text-xl font-bold tracking-wide text-tria-text">
                ALERTAS
              </h1>
            </div>
          </div>

          <span className="text-xs text-tria-muted tabular-nums">
            {lineNameById.get(targetLineId) ?? `Línea ${targetLineId}`} ·{' '}
            <strong className="text-tria-alert">{counts.nueva}</strong> pendientes
          </span>
        </div>
      </div>

      <main className="flex-1 px-4 sm:px-6 py-6">
        <Panel className="max-w-[1600px] mx-auto overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-tria-border flex flex-wrap items-center justify-between gap-3 bg-tria-bg/50">
            <div className="inline-flex rounded-md bg-tria-bg border border-tria-border divide-x divide-tria-border overflow-hidden">
              {(
                [
                  { id: 'nueva', label: `Pendientes (${counts.nueva})` },
                  { id: 'atendida', label: `Atendidas (${counts.atendida})` },
                  { id: 'todas', label: `Todas (${counts.todas})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3.5 py-1.5 text-xs font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
                    filter === tab.id
                      ? 'bg-tria-action/20 text-tria-logo-blue'
                      : 'text-tria-muted hover:text-tria-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <span className="text-xs text-tria-muted tabular-nums">
              Mostrando {visibleAlerts.length} de {filteredAlerts.length}
            </span>
          </div>

          {loading ? (
            <p className="text-center text-tria-muted py-10 text-sm">
              Cargando alertas...
            </p>
          ) : visibleAlerts.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-[#56D364] mx-auto" />
              <p className="text-tria-muted font-medium text-sm">
                No hay alertas en esta vista.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-tria-border">
              {visibleAlerts.map((alert) => (
                <AlertItem
                  key={alert.id}
                  alert={alert}
                  showChevron
                  onInspect={(item) => setSelectedAlertId(item.id)}
                />
              ))}
            </div>
          )}
        </Panel>
      </main>

      <AlertDetailModal
        alert={selectedAlert}
        lineName={
          selectedAlert
            ? (lineNameById.get(selectedAlert.lineId) ??
              `Línea ${selectedAlert.lineId}`)
            : ''
        }
        onClose={() => setSelectedAlertId(null)}
        onMarkAsAttended={markAsAttended}
      />
    </div>
  );
}

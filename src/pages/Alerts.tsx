import { AlertTriangle, ArrowLeft } from 'lucide-react';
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

export function Alerts() {
  const alerts = useAlertsStore((s) => s.alerts);
  const loading = useAlertsStore((s) => s.loading);
  const activeLineId = useAlertsStore((s) => s.activeLineId);
  const fetchAlerts = useAlertsStore((s) => s.fetchAlerts);
  const markAsAttended = useAlertsStore((s) => s.markAsAttended);

  const [lines, setLines] = useState<ProductionLine[]>([]);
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

  const visibleAlerts = useMemo(() => alerts.slice(0, MAX_RENDERED_ALERTS), [alerts]);

  const selectedAlert: Alert | null = useMemo(
    () => alerts.find((a) => a.id === selectedAlertId) ?? null,
    [alerts, selectedAlertId]
  );

  return (
    <div className="min-h-screen bg-tria-bg flex flex-col">
      <Header />

      <main className="flex-1 px-4 sm:px-8 py-8">
        <Panel className="max-w-4xl mx-auto px-5 py-7 sm:px-10 sm:py-9">
          <div className="flex items-center justify-between gap-4 mb-6">
            <Link
              to={`/lineas/${targetLineId}`}
              className="inline-flex items-center gap-2 rounded-xl bg-tria-action hover:bg-tria-action-hover px-4 py-2 text-sm font-semibold text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver a la línea
            </Link>
            {alerts.length > MAX_RENDERED_ALERTS && (
              <span className="text-xs text-white/65">
                Mostrando {MAX_RENDERED_ALERTS} más recientes de {alerts.length}
              </span>
            )}
          </div>

          <div className="flex items-center justify-center gap-3 mb-8">
            <AlertTriangle className="w-7 h-7 text-tria-alert shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-bold tracking-wide text-white">
              ALERTAS
            </h1>
            <AlertTriangle className="w-7 h-7 text-tria-alert shrink-0" />
          </div>

          {loading ? (
            <p className="text-center text-white/70 py-10">Cargando alertas...</p>
          ) : visibleAlerts.length === 0 ? (
            <p className="text-center text-white/75 py-10">
              No hay alertas registradas en esta línea.
            </p>
          ) : (
            <div className="space-y-3">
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

import { AlertTriangle, ArrowLeft, CheckCircle2, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertDetailModal } from '../components/AlertDetailModal';
import { AlertItem } from '../components/AlertItem';
import { Header } from '../components/Header';
import { Panel } from '../components/Panel';
import { alertsService, linesService } from '../services';
import { useAlertsStore } from '../store/useAlertsStore';
import type { Alert, ProductionLine } from '../types';

const MAX_RENDERED_ALERTS = 60;
type AlertFilter = 'nueva' | 'atendida' | 'todas';

export function Alerts() {
  const alerts = useAlertsStore((s) => s.alerts);
  const loading = useAlertsStore((s) => s.loading);
  const activeLineId = useAlertsStore((s) => s.activeLineId);
  const fetchAlerts = useAlertsStore((s) => s.fetchAlerts);
  const addIncomingAlert = useAlertsStore((s) => s.addIncomingAlert);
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

  const handleAddManualAlert = async () => {
    const created = await alertsService.simulateAlert?.(targetLineId);
    if (created) {
      addIncomingAlert(created);
      setFilter('nueva');
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <main className="flex-1 px-4 sm:px-8 py-8">
        <Panel className="max-w-4xl mx-auto px-5 py-7 sm:px-10 sm:py-9">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                to={`/lineas/${targetLineId}`}
                className="inline-flex items-center gap-2 rounded-xl bg-tria-action hover:bg-tria-action-hover px-4 py-2 text-sm font-semibold text-white shadow transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Volver a la línea
              </Link>

              {targetLineId === '1' && (
                <button
                  type="button"
                  onClick={handleAddManualAlert}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-tria-alert hover:bg-yellow-300 px-3.5 py-2 text-sm font-bold text-slate-950 shadow transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Agregar alerta
                </button>
              )}
            </div>

            <div className="inline-flex rounded-xl bg-slate-950/45 border border-white/10 p-1 gap-1">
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    filter === tab.id
                      ? 'bg-tria-action text-white shadow'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 mb-7">
            <AlertTriangle className="w-7 h-7 text-tria-alert shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-bold tracking-wide text-white">
              ALERTAS
            </h1>
            <AlertTriangle className="w-7 h-7 text-tria-alert shrink-0" />
          </div>

          {loading ? (
            <p className="text-center text-white/70 py-10">Cargando alertas...</p>
          ) : visibleAlerts.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-9 h-9 text-emerald-400 mx-auto" />
              <p className="text-white/80 font-medium">No hay alertas en esta vista.</p>
            </div>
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

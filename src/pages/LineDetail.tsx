import { AlertTriangle, ArrowLeft, BarChart3, Settings } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import alertaSound from '../assets/alerta.mp3';
import { AlertItem } from '../components/AlertItem';
import { Header } from '../components/Header';
import { Panel } from '../components/Panel';
import { VideoPlayer } from '../components/VideoPlayer';
import { alertsService, linesService, streamService } from '../services';
import { useAlertsStore } from '../store/useAlertsStore';
import type { ProductionLine } from '../types';

const DEFAULT_ACTIVE_SECONDS = 2 * 3600 + 31 * 60 + 42;

function formatOperationTime(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function LineDetail() {
  const { id = '1' } = useParams<{ id: string }>();

  const [line, setLine] = useState<ProductionLine | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [operationSeconds, setOperationSeconds] = useState(DEFAULT_ACTIVE_SECONDS);
  const [flashBorder, setFlashBorder] = useState(false);
  const [isSoundPlaying, setIsSoundPlaying] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const alerts = useAlertsStore((s) => s.alerts);
  const latestAlertId = useAlertsStore((s) => s.latestAlertId);
  const setActiveLineId = useAlertsStore((s) => s.setActiveLineId);
  const fetchAlerts = useAlertsStore((s) => s.fetchAlerts);
  const addIncomingAlert = useAlertsStore((s) => s.addIncomingAlert);
  const markAsAttended = useAlertsStore((s) => s.markAsAttended);

  const stopAlertSound = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsSoundPlaying(false);
  }, []);

  const playAlertSound = useCallback(() => {
    if (!audioRef.current) {
      const audio = new Audio(alertaSound);
      audio.onended = () => setIsSoundPlaying(false);
      audioRef.current = audio;
    }
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    setIsSoundPlaying(true);
    Promise.resolve(audioRef.current.play()).catch(() => {
      setIsSoundPlaying(false);
    });
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setActiveLineId(id);

    Promise.all([
      linesService.getLine(id),
      streamService.getStreamUrl(id),
      fetchAlerts(id),
    ])
      .then(([lineData, url]) => {
        if (!active) return;
        setLine(lineData);
        setStreamUrl(url);
        setOperationSeconds(lineData?.status === 'activa' ? DEFAULT_ACTIVE_SECONDS : 0);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, fetchAlerts, setActiveLineId]);

  useEffect(() => {
    if (line?.status !== 'activa') return;
    const timer = window.setInterval(() => {
      setOperationSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [line?.status]);

  // Suscripción a alertas: el sonido y destello se activan al detectar/simular una inconsistencia
  useEffect(() => {
    let flashTimeout: number | undefined;
    const unsubscribe = alertsService.subscribe(id, (newAlert) => {
      addIncomingAlert(newAlert);
      setFlashBorder(true);
      window.clearTimeout(flashTimeout);
      flashTimeout = window.setTimeout(() => setFlashBorder(false), 1200);
      playAlertSound();
    });

    return () => {
      unsubscribe();
      window.clearTimeout(flashTimeout);
      stopAlertSound();
    };
  }, [id, addIncomingAlert, playAlertSound, stopAlertSound]);

  const handleSimulateError = () => {
    void alertsService.simulateAlert?.(id);
  };

  const recentAlerts = alerts.slice(0, 5);

  return (
    <div className="min-h-screen bg-tria-bg flex flex-col">
      <Header />

      {/* Banda morada con nombre de la línea */}
      <div className="w-full bg-tria-bg border-b border-white/10 px-4 sm:px-8 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/lineas"
              aria-label="Volver a mis líneas de producción"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-lg sm:text-2xl font-bold text-white truncate">
              {loading
                ? 'Cargando línea...'
                : (line?.name ?? 'Línea de producción no encontrada')}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              to={`/lineas/${id}/indicadores`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-tria-action hover:bg-tria-action-hover px-4 py-2 text-sm font-semibold text-white transition-colors shadow"
            >
              <BarChart3 className="w-4 h-4" />
              Indicadores
            </Link>
            <Link
              to={`/lineas/${id}/configuracion`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-4 py-2 text-sm font-semibold text-white transition-colors"
            >
              <Settings className="w-4 h-4" />
              Configuración
            </Link>
          </div>
        </div>
      </div>

      <main className="flex-1 px-4 sm:px-8 py-6">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Zona izquierda: VideoPlayer */}
          <div className="lg:col-span-8">
            <VideoPlayer
              streamUrl={streamUrl}
              flashBorder={flashBorder}
              isSoundPlaying={isSoundPlaying}
              onPlayAlertSound={playAlertSound}
              onStopAlertSound={stopAlertSound}
              onSimulateError={handleSimulateError}
            />
          </div>

          {/* Panel derecho: Alertas */}
          <Panel className="lg:col-span-4 p-5 sm:p-6 flex flex-col">
            <div className="flex items-center justify-center gap-2.5 pb-3 border-b border-white/10">
              <AlertTriangle className="w-6 h-6 text-tria-alert" />
              <h2 className="text-xl font-bold tracking-wide text-white">ALERTAS</h2>
            </div>

            <p className="text-sm text-white/85 text-center mt-3 mb-4 font-medium tabular-nums">
              Tiempo de operación: {formatOperationTime(operationSeconds)} hrs
            </p>

            {recentAlerts.length === 0 ? (
              <div className="py-10 text-center text-white/60 text-sm">
                No hay alertas recientes para esta línea.
              </div>
            ) : (
              <div className="space-y-2.5">
                {recentAlerts.map((alert) => (
                  <AlertItem
                    key={alert.id}
                    alert={alert}
                    isHighlighted={alert.id === latestAlertId}
                    onMarkAttended={markAsAttended}
                  />
                ))}
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-white/10 flex justify-center">
              <Link
                to="/alertas"
                className="w-full text-center rounded-xl bg-tria-action hover:bg-tria-action-hover px-5 py-2.5 text-sm font-semibold text-white transition-colors"
              >
                Ver todas
              </Link>
            </div>
          </Panel>
        </div>
      </main>
    </div>
  );
}

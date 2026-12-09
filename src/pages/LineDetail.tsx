import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Power,
  PowerOff,
  Settings,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import alertaSound from '../assets/alerta.mp3';
import { AlertItem } from '../components/AlertItem';
import { DatasetCapturePanel } from '../components/DatasetCapturePanel';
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

function OperationTimer({ running }: { running: boolean }) {
  const [seconds, setSeconds] = useState(running ? DEFAULT_ACTIVE_SECONDS : 0);

  useEffect(() => {
    setSeconds(running ? DEFAULT_ACTIVE_SECONDS : 0);
    if (!running) return;
    const timer = window.setInterval(() => {
      setSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  return (
    <div className="mt-3 mb-4 rounded-xl bg-slate-950/45 border border-white/10 px-3.5 py-2.5 flex items-center justify-center gap-2 text-sm text-sky-100 font-medium tabular-nums">
      <Clock className="w-4 h-4 text-tria-action shrink-0" />
      <span>Tiempo de operación: {formatOperationTime(seconds)} hrs</span>
    </div>
  );
}

export function LineDetail() {
  const { id = '1' } = useParams<{ id: string }>();

  const [line, setLine] = useState<ProductionLine | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingCamera, setTogglingCamera] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [devMode, setDevMode] = useState(false);
  const [flashBorder, setFlashBorder] = useState(false);
  const [isSoundPlaying, setIsSoundPlaying] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const alerts = useAlertsStore((s) => s.alerts);
  const latestAlertId = useAlertsStore((s) => s.latestAlertId);
  const setActiveLineId = useAlertsStore((s) => s.setActiveLineId);
  const fetchAlerts = useAlertsStore((s) => s.fetchAlerts);
  const addIncomingAlert = useAlertsStore((s) => s.addIncomingAlert);
  const markAsAttended = useAlertsStore((s) => s.markAsAttended);

  const isBottlesLine = id === '1';
  const isCameraEnabled = line ? (line.isActive ?? line.status === 'activa') : false;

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
    setToggleError(null);
    setActiveLineId(id);
    if (id !== '1') {
      setDevMode(false);
    }

    Promise.all([
      linesService.getLine(id),
      streamService.getStreamUrl(id),
      fetchAlerts(id),
    ])
      .then(([lineData, url]) => {
        if (!active) return;
        setLine(lineData);
        setStreamUrl(url);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, fetchAlerts, setActiveLineId]);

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

  const handleToggleCamera = async () => {
    if (!linesService.toggleLineCamera || togglingCamera) return;
    setToggleError(null);
    setTogglingCamera(true);
    try {
      const updatedLines = await linesService.toggleLineCamera(id);
      const updatedLine = updatedLines.find((item) => item.id === id) ?? null;
      setLine(updatedLine);
      const nextUrl = await streamService.getStreamUrl(id);
      setStreamUrl(nextUrl);
    } catch (err) {
      setToggleError(
        err instanceof Error
          ? err.message
          : 'No se pudo cambiar el estado de la cámara.'
      );
    } finally {
      setTogglingCamera(false);
    }
  };

  const handleSimulateError = () => {
    void alertsService.simulateAlert?.(id);
  };

  const showDevTools = isBottlesLine && devMode;
  const pendingAlerts = alerts.filter((alert) => alert.status === 'nueva');
  const recentAlerts = pendingAlerts.slice(0, 5);

  return (
    <div className="min-h-screen flex flex-col relative">
      <Header />

      {/* Banda superior con nombre de la línea y controles */}
      <div className="w-full bg-black/15 backdrop-blur-sm border-b border-white/10 px-4 sm:px-8 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/lineas"
              aria-label="Volver a mis líneas de producción"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold text-white truncate">
                {loading
                  ? 'Cargando línea...'
                  : (line?.name ?? 'Línea de producción no encontrada')}
              </h1>
              {line && (
                <p className="text-xs text-sky-200/75">Producto: {line.product}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {line && (
              <button
                type="button"
                onClick={() => void handleToggleCamera()}
                disabled={togglingCamera}
                aria-pressed={isCameraEnabled}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold border transition-colors ${
                  isCameraEnabled
                    ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-200'
                    : 'bg-slate-800/80 hover:bg-slate-700/80 border-white/15 text-white/80'
                }`}
              >
                {isCameraEnabled ? (
                  <Power className="w-4 h-4 text-emerald-300" />
                ) : (
                  <PowerOff className="w-4 h-4 text-amber-300" />
                )}
                <span>
                  {isCameraEnabled ? 'Cámara habilitada' : 'Deshabilitado / Apagado'}
                </span>
              </button>
            )}

            <Link
              to={`/lineas/${id}/indicadores`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-tria-action hover:bg-tria-action-hover px-4 py-2 text-sm font-semibold text-white transition-colors shadow-md"
            >
              <BarChart3 className="w-4 h-4" />
              Indicadores
            </Link>
            <Link
              to={`/lineas/${id}/configuracion`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 px-4 py-2 text-sm font-semibold text-white transition-colors"
            >
              <Settings className="w-4 h-4" />
              Configuración
            </Link>
          </div>
        </div>
      </div>

      {toggleError && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4">
          <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-4 py-2.5 text-xs sm:text-sm text-amber-100 flex flex-wrap items-center justify-between gap-2">
            <span>{toggleError}</span>
            <Link
              to={`/lineas/${id}/configuracion`}
              className="font-semibold underline text-white hover:text-sky-200"
            >
              Ir a Red de Cámara
            </Link>
          </div>
        </div>
      )}

      <main className="flex-1 px-4 sm:px-6 py-6">
        <div className="max-w-[1600px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Panel izquierdo: Captura de dataset solo cuando Modo Dev está activo en Botellas */}
          {showDevTools && (
            <div className="lg:col-span-3">
              <DatasetCapturePanel />
            </div>
          )}

          {/* Zona central/izquierda: VideoPlayer */}
          <div className={showDevTools ? 'lg:col-span-6' : 'lg:col-span-8'}>
            <VideoPlayer
              streamUrl={streamUrl}
              softwareDisabled={Boolean(line && !isCameraEnabled)}
              flashBorder={flashBorder}
              isSoundPlaying={isSoundPlaying}
              onPlayAlertSound={showDevTools ? playAlertSound : undefined}
              onStopAlertSound={showDevTools ? stopAlertSound : undefined}
              onSimulateError={showDevTools ? handleSimulateError : undefined}
            />
          </div>

          {/* Panel derecho: Alertas pendientes */}
          <Panel
            className={`${
              showDevTools ? 'lg:col-span-3' : 'lg:col-span-4'
            } p-5 sm:p-6 flex flex-col`}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-tria-alert" />
                <h2 className="text-lg font-bold tracking-wide text-white">ALERTAS</h2>
              </div>
              <span className="rounded-full bg-tria-alert/15 border border-tria-alert/30 px-2.5 py-0.5 text-xs font-semibold text-tria-alert tabular-nums">
                {pendingAlerts.length} pendientes
              </span>
            </div>

            <OperationTimer running={isCameraEnabled} />

            {recentAlerts.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                <p className="text-sm font-medium text-white/75">
                  No hay alertas pendientes para esta línea.
                </p>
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
                className="w-full text-center rounded-xl bg-tria-action hover:bg-tria-action-hover px-5 py-2.5 text-sm font-semibold text-white shadow transition-colors"
              >
                Ver todas
              </Link>
            </div>
          </Panel>
        </div>
      </main>

      {/* Acceso discreto a Modo Dev solo en Botellas (esquina inferior derecha) */}
      {isBottlesLine && (
        <button
          type="button"
          onClick={() => setDevMode((prev) => !prev)}
          title={devMode ? 'Ocultar Modo Dev' : 'Modo Dev'}
          aria-label="Modo Dev"
          aria-pressed={devMode}
          className={`fixed bottom-4 right-4 z-30 inline-flex items-center gap-1.5 rounded-full border p-2.5 shadow-lg transition-all ${
            devMode
              ? 'bg-tria-action/90 border-sky-300/60 text-white opacity-100'
              : 'bg-slate-950/70 border-white/15 text-white/55 opacity-55 hover:opacity-100 hover:text-white'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          {devMode && <span className="text-[11px] font-semibold pr-1">Dev</span>}
        </button>
      )}
    </div>
  );
}

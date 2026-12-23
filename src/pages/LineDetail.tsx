import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Lock,
  Power,
  PowerOff,
  Settings,
  Wrench,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import alertaSound from '../assets/alerta.mp3';
import { AlertItem } from '../components/AlertItem';
import { DatasetCapturePanel } from '../components/DatasetCapturePanel';
import { Header } from '../components/Header';
import { LineMetricsSummary } from '../components/LineMetricsSummary';
import { LiveCalibrationPanel } from '../components/LiveCalibrationPanel';
import { ModelEvalPanel } from '../components/ModelEvalPanel';
import { Panel } from '../components/Panel';
import { VideoPlayer } from '../components/VideoPlayer';
import { alertsService, linesService, streamService, systemService } from '../services';
import { useAlertsStore } from '../store/useAlertsStore';
import type { DevModeStatus, ProductionLine } from '../types';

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
    <div className="border-b border-tria-border bg-tria-bg/60 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-tria-text font-medium tabular-nums">
      <span className="inline-flex items-center gap-2 text-tria-muted">
        <Clock className="w-3.5 h-3.5 text-tria-logo-blue shrink-0" />
        <span>Tiempo de operación:</span>
      </span>
      <span className="font-bold text-tria-text">
        {formatOperationTime(seconds)} hrs
      </span>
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
  const [devModeStatus, setDevModeStatus] = useState<DevModeStatus>({
    locked: false,
    has_pin: false,
  });
  const [showUnlockPrompt, setShowUnlockPrompt] = useState(false);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [metaRefreshKey, setMetaRefreshKey] = useState(0);
  const [metricsRefreshTick, setMetricsRefreshTick] = useState(0);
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
      systemService.getDevModeStatus(),
      fetchAlerts(id),
    ])
      .then(([lineData, url, devStatus]) => {
        if (!active) return;
        setLine(lineData);
        setStreamUrl(url);
        setDevModeStatus(devStatus);
        if (devStatus.locked) {
          setDevMode(false);
        }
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

  const handleMarkAlertAttended = useCallback(
    async (alertId: string) => {
      await markAsAttended(alertId);
      setMetricsRefreshTick((prev) => prev + 1);
    },
    [markAsAttended]
  );

  const handleUnlockDevMode = async (e?: FormEvent) => {
    e?.preventDefault();
    setUnlockError(null);
    setUnlocking(true);
    try {
      const next = await systemService.updateDevModeLock({
        locked: false,
        pin: devModeStatus.has_pin ? unlockPin : undefined,
      });
      setDevModeStatus(next);
      setUnlockPin('');
      setShowUnlockPrompt(false);
    } catch (err) {
      setUnlockError(
        err instanceof Error ? err.message : 'No se pudo desbloquear Modo Dev.'
      );
    } finally {
      setUnlocking(false);
    }
  };

  const showDevTools = isBottlesLine && devMode && !devModeStatus.locked;
  const pendingAlerts = alerts.filter((alert) => alert.status === 'nueva');
  const recentAlerts = pendingAlerts.slice(0, 5);

  return (
    <div className="min-h-screen flex flex-col relative">
      <Header />

      {/* Banda superior con nombre de la línea y controles */}
      <div className="w-full bg-tria-panel border-b border-tria-border px-4 sm:px-6 py-3.5 tria-ruler-top">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/lineas"
              aria-label="Volver a mis líneas de producción"
              className="p-2 rounded-md bg-tria-bg hover:bg-tria-elevated border border-tria-border text-tria-text transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-tria-text truncate">
                {loading
                  ? 'Cargando línea...'
                  : (line?.name ?? 'Línea de producción no encontrada')}
              </h1>
              {line && (
                <p className="text-xs text-tria-muted">
                  Producto: <span className="text-tria-text/90">{line.product}</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {line && (
              <button
                type="button"
                onClick={() => void handleToggleCamera()}
                disabled={togglingCamera}
                aria-pressed={isCameraEnabled}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs sm:text-sm font-semibold border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue ${
                  isCameraEnabled
                    ? 'bg-tria-arrow-bg/10 hover:bg-tria-arrow-bg/20 border-tria-arrow-bg/40 text-[#56D364]'
                    : 'bg-tria-bg hover:bg-tria-elevated border-tria-border-strong text-tria-muted hover:text-tria-text'
                }`}
              >
                {isCameraEnabled ? (
                  <Power className="w-4 h-4 text-[#56D364]" />
                ) : (
                  <PowerOff className="w-4 h-4 text-tria-alert" />
                )}
                <span>
                  {isCameraEnabled ? 'Cámara habilitada' : 'Deshabilitado / Apagado'}
                </span>
              </button>
            )}

            <Link
              to={`/lineas/${id}/indicadores`}
              className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <BarChart3 className="w-4 h-4" />
              Indicadores
            </Link>
            <Link
              to={`/lineas/${id}/configuracion`}
              className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              <Settings className="w-4 h-4" />
              Configuración
            </Link>
          </div>
        </div>
      </div>

      {toggleError && (
        <div className="max-w-[1600px] mx-auto w-full px-4 sm:px-6 pt-4">
          <div className="rounded-lg bg-tria-alert/10 border border-tria-alert/40 px-4 py-2.5 text-xs sm:text-sm text-tria-alert flex flex-wrap items-center justify-between gap-2">
            <span>{toggleError}</span>
            <Link
              to={`/lineas/${id}/configuracion`}
              className="font-semibold underline text-tria-text hover:text-tria-logo-blue"
            >
              Ir a Red de Cámara
            </Link>
          </div>
        </div>
      )}

      <main className="flex-1 px-4 sm:px-6 py-5 pb-6">
        <div className="max-w-[1600px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Apartado aislado de Modo Dev (entrenamiento y pruebas) */}
          {showDevTools && (
            <div className="lg:col-span-3">
              <DatasetCapturePanel />
            </div>
          )}

          {/* Visor de cámara */}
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

          {/* Panel de alertas pendientes (filas hairline divididas, sin tarjetas anidadas) */}
          <Panel
            className={`${
              showDevTools ? 'lg:col-span-3' : 'lg:col-span-4'
            } overflow-hidden flex flex-col tria-ruler-top`}
          >
            <div className="px-4 py-3.5 flex items-center justify-between gap-2 border-b border-tria-border">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-tria-alert" />
                <h2 className="text-sm font-bold tracking-wider uppercase text-tria-text">
                  ALERTAS
                </h2>
              </div>
              <span className="rounded-md bg-tria-alert/15 border border-tria-alert/35 px-2 py-0.5 text-xs font-semibold text-tria-alert tabular-nums">
                {pendingAlerts.length} pendientes
              </span>
            </div>

            <OperationTimer running={isCameraEnabled} />

            {recentAlerts.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-[#56D364] mx-auto" />
                <p className="text-sm font-medium text-tria-muted">
                  No hay alertas pendientes para esta línea.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-tria-border">
                {recentAlerts.map((alert) => (
                  <AlertItem
                    key={alert.id}
                    alert={alert}
                    isHighlighted={alert.id === latestAlertId}
                    onMarkAttended={handleMarkAlertAttended}
                  />
                ))}
              </div>
            )}

            <div className="p-3.5 border-t border-tria-border bg-tria-bg/40">
              <Link
                to="/alertas"
                className="block w-full text-center rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-4 py-2 text-sm font-semibold text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
              >
                Ver todas
              </Link>
            </div>
          </Panel>
        </div>

        {/* Resumen compacto de métricas configuradas (siempre visible para usuario normal) */}
        <div className="max-w-[1600px] mx-auto mt-5">
          <LineMetricsSummary lineId={id} refreshTrigger={metricsRefreshTick} />
        </div>

        {/* Calibración en vivo y resultados del modelo ONNX (solo visible en Modo Dev) */}
        {showDevTools && (
          <div className="max-w-[1600px] mx-auto mt-5 space-y-5">
            <LiveCalibrationPanel
              lineId={id}
              onThresholdUpdated={() => setMetaRefreshKey((prev) => prev + 1)}
            />
            <ModelEvalPanel refreshTrigger={metaRefreshKey} />
          </div>
        )}

        {/* Acceso discreto y aislado a Modo Dev solo en Botellas */}
        {isBottlesLine && (
          <div className="max-w-[1600px] mx-auto mt-5 pt-3 border-t border-tria-border/60 flex flex-col items-end gap-2">
            {devModeStatus.locked ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (devModeStatus.has_pin) {
                      setShowUnlockPrompt((prev) => !prev);
                      setUnlockError(null);
                    } else {
                      void handleUnlockDevMode();
                    }
                  }}
                  disabled={unlocking}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-tria-border bg-tria-panel px-2.5 py-1.5 text-xs text-tria-muted hover:text-tria-text hover:border-tria-border-strong transition-colors"
                >
                  <Lock className="w-3.5 h-3.5 text-tria-alert" />
                  <span>Modo Dev bloqueado</span>
                </button>

                {showUnlockPrompt && devModeStatus.has_pin && (
                  <form
                    onSubmit={(e) => void handleUnlockDevMode(e)}
                    className="flex flex-wrap items-center gap-2 rounded-lg bg-tria-panel border border-tria-border p-2.5"
                  >
                    <input
                      type="password"
                      value={unlockPin}
                      onChange={(e) => setUnlockPin(e.target.value)}
                      placeholder="PIN de desbloqueo"
                      aria-label="PIN de Modo Dev"
                      className="rounded-md bg-tria-bg border border-tria-border-strong px-2.5 py-1 text-xs text-tria-text focus:outline-none focus:border-tria-logo-blue"
                    />
                    <button
                      type="submit"
                      disabled={unlocking || !unlockPin.trim()}
                      className="rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 px-3 py-1 text-xs font-semibold text-tria-logo-blue hover:text-white disabled:opacity-50 transition-colors"
                    >
                      Desbloquear
                    </button>
                    {unlockError && (
                      <span role="alert" className="text-xs text-[#FF7B72] w-full">
                        {unlockError}
                      </span>
                    )}
                  </form>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setDevMode((prev) => !prev)}
                title={devMode ? 'Ocultar Modo Dev' : 'Modo Dev'}
                aria-label="Modo Dev"
                aria-pressed={devMode}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                  devMode
                    ? 'bg-tria-dev/15 border-tria-dev/60 text-tria-dev font-semibold'
                    : 'bg-tria-panel border-tria-border text-tria-muted hover:text-tria-text hover:border-tria-border-strong'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>{devMode ? 'Dev activo' : 'Modo Dev'}</span>
              </button>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

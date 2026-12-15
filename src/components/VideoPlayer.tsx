import {
  AlertTriangle,
  Camera,
  Pause,
  Play,
  PowerOff,
  RefreshCw,
  Square,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { useEffect, useState } from 'react';

interface VideoPlayerProps {
  streamUrl?: string | null;
  softwareDisabled?: boolean;
  flashBorder?: boolean;
  isSoundPlaying?: boolean;
  onPlayAlertSound?: () => void;
  onStopAlertSound?: () => void;
  onSimulateError?: () => void;
}

/**
 * Reproductor de video para la cámara de inspección.
 * - streamUrl = null/undefined -> muestra "Sin señal de cámara".
 * - streamUrl = "mock://..."   -> muestra simulación visual de banda transportadora.
 * - streamUrl real (http/ws)   -> punto de conexión para MJPEG, HLS o WebRTC.
 */
export function VideoPlayer({
  streamUrl = null,
  softwareDisabled = false,
  flashBorder = false,
  isSoundPlaying = false,
  onPlayAlertSound,
  onStopAlertSound,
  onSimulateError,
}: VideoPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(true);
  const [streamError, setStreamError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const isMockStream = Boolean(streamUrl?.startsWith('mock://'));
  const hasRealStream = Boolean(streamUrl && !isMockStream);
  const isVideoFileStream = Boolean(
    streamUrl && /\.(mp4|webm|m3u8)(\?|$)/i.test(streamUrl)
  );
  const isFeedReady = Boolean(!softwareDisabled && streamUrl && !streamError);
  const isLiveActive = isFeedReady && isPlaying;
  const hasAlertControls = Boolean(
    onPlayAlertSound || onStopAlertSound || onSimulateError
  );

  useEffect(() => {
    setStreamError(false);
  }, [streamUrl, isPlaying, retryCount]);

  const statusBadge = softwareDisabled
    ? { label: 'DESHABILITADA', dotClass: 'bg-tria-alert' }
    : !streamUrl
      ? { label: 'SIN SEÑAL', dotClass: 'bg-tria-muted' }
      : streamError
        ? { label: 'SIN CONEXIÓN', dotClass: 'bg-tria-rec' }
        : isPlaying
          ? { label: 'REC', dotClass: 'bg-tria-rec animate-pulse' }
          : { label: 'PAUSADA', dotClass: 'bg-tria-alert' };

  const telemetryText = softwareDisabled
    ? 'ESP32-S3 · EN ESPERA'
    : !streamUrl
      ? 'SIN ENDPOINT CONFIGURADO'
      : streamError
        ? 'ENLACE INTERRUMPIDO'
        : isMockStream
          ? 'CAM-01 · 30 FPS · SIM'
          : 'CAM-01 · 30 FPS · MJPEG';

  return (
    <div
      className={`rounded-lg overflow-hidden bg-[#090C10] border transition-colors ${
        flashBorder ? 'border-tria-rec animate-border-flash' : 'border-tria-border'
      }`}
    >
      {/* Área principal de video */}
      <div className="relative aspect-video w-full bg-[#090C10] flex items-center justify-center overflow-hidden">
        {/* HUD superior */}
        <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between pointer-events-none">
          <div className="inline-flex items-center gap-2 rounded-md bg-tria-bg/90 border border-tria-border-strong px-2.5 py-1 text-[11px] font-bold tracking-wider text-tria-text">
            <span className={`w-2 h-2 rounded-full ${statusBadge.dotClass}`} />
            <span>{statusBadge.label}</span>
          </div>

          <div className="hidden sm:inline-flex items-center gap-2 rounded-md bg-tria-bg/90 border border-tria-border px-2.5 py-1 text-[11px] font-medium text-tria-muted tabular-nums">
            <Camera className="w-3.5 h-3.5 text-tria-logo-blue" />
            <span>{telemetryText}</span>
          </div>
        </div>

        {softwareDisabled ? (
          <div className="flex flex-col items-center justify-center gap-3 text-tria-muted px-4 text-center">
            <div className="w-14 h-14 rounded-xl bg-tria-alert/10 border border-tria-alert/30 flex items-center justify-center">
              <PowerOff className="w-7 h-7 text-tria-alert" />
            </div>
            <p className="text-base font-semibold text-tria-text">
              Cámara deshabilitada en esta pestaña
            </p>
            <p className="text-xs text-tria-muted max-w-sm">
              Deshabilitada / Apagado a nivel software. La cámara física ESP32-S3 sigue
              encendida y puedes volver a habilitarla cuando lo necesites.
            </p>
          </div>
        ) : (
          !streamUrl && (
            <div className="flex flex-col items-center justify-center gap-3 text-tria-muted px-4 text-center">
              <div className="w-14 h-14 rounded-xl bg-tria-panel border border-tria-border flex items-center justify-center">
                <VideoOff className="w-7 h-7 text-tria-muted" />
              </div>
              <p className="text-base font-semibold text-tria-text">
                Sin señal de cámara
              </p>
              <p className="text-xs text-tria-muted max-w-xs">
                Verifica la conexión física o el endpoint configurado para esta línea.
              </p>
            </div>
          )
        )}

        {!softwareDisabled && isMockStream && (
          <div className="w-full h-full relative flex flex-col items-center justify-center bg-[#090C10] select-none">
            {/* Cuadrícula hairline de inspección */}
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #262C36 1px, transparent 1px), linear-gradient(to bottom, #262C36 1px, transparent 1px)',
                backgroundSize: '44px 44px',
              }}
            />

            {/* Retícula de detección */}
            <div className="relative z-10 flex flex-col items-center gap-4">
              <div className="relative w-64 sm:w-80 h-36 sm:h-44 rounded-lg border border-tria-action/45 bg-tria-bg/80 flex items-center justify-center gap-6 px-6 overflow-hidden">
                <span className="absolute top-2 left-2 w-3 h-3 border-t-2 border-l-2 border-tria-logo-blue" />
                <span className="absolute top-2 right-2 w-3 h-3 border-t-2 border-r-2 border-tria-logo-blue" />
                <span className="absolute bottom-2 left-2 w-3 h-3 border-b-2 border-l-2 border-tria-logo-blue" />
                <span className="absolute bottom-2 right-2 w-3 h-3 border-b-2 border-r-2 border-tria-logo-blue" />

                {isPlaying && (
                  <div className="absolute inset-x-4 h-px bg-tria-logo-blue/80 animate-scan-line" />
                )}

                <div
                  className={`flex items-center gap-6 ${
                    isPlaying ? 'animate-conveyor-move' : ''
                  }`}
                >
                  {[1, 2, 3].map((bottle) => (
                    <div key={bottle} className="flex flex-col items-center">
                      <div className="w-3.5 h-2 rounded-t bg-tria-logo-blue/80" />
                      <div className="w-8 h-16 rounded border border-tria-logo-blue/75 bg-tria-action/15" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="inline-flex items-center gap-2 rounded-md bg-tria-panel border border-tria-border px-3 py-1 text-xs text-tria-muted font-medium">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isPlaying ? 'bg-tria-arrow-bg' : 'bg-tria-alert'
                  }`}
                />
                <span>
                  Cámara de línea activa — Vista simulada (
                  {isPlaying ? 'En vivo' : 'Pausada'})
                </span>
              </div>
            </div>
          </div>
        )}

        {!softwareDisabled &&
          hasRealStream &&
          (streamError ? (
            <div className="flex flex-col items-center justify-center gap-3 text-tria-muted px-4 text-center">
              <div className="w-14 h-14 rounded-xl bg-tria-panel border border-tria-border flex items-center justify-center">
                <VideoOff className="w-7 h-7 text-tria-rec" />
              </div>
              <p className="text-base font-semibold text-tria-text">
                No se pudo conectar al stream de la cámara
              </p>
              <p className="text-xs text-tria-muted max-w-sm break-all">{streamUrl}</p>
              <button
                type="button"
                onClick={() => setRetryCount((prev) => prev + 1)}
                className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action px-3.5 py-2 text-xs font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reintentar conexión
              </button>
            </div>
          ) : !isPlaying ? (
            <div className="flex flex-col items-center justify-center gap-2 text-tria-muted px-4 text-center">
              <Pause className="w-8 h-8 text-tria-muted" />
              <p className="text-sm font-semibold text-tria-text">
                Transmisión pausada
              </p>
            </div>
          ) : isVideoFileStream ? (
            <video
              src={streamUrl ?? undefined}
              autoPlay
              muted
              playsInline
              onError={() => setStreamError(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <img
              key={`${streamUrl}-${retryCount}`}
              src={streamUrl ?? undefined}
              alt="Stream en vivo de la cámara ESP32-S3"
              onError={() => setStreamError(true)}
              className="w-full h-full object-contain"
            />
          ))}
      </div>

      {/* Barra de controles reales de transmisión */}
      <div className="bg-tria-panel border-t border-tria-border px-4 py-3 space-y-3 tria-ruler-top">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {isFeedReady ? (
            <div className="flex items-center gap-3 w-full">
              <button
                type="button"
                onClick={() => setIsPlaying((prev) => !prev)}
                aria-label={isPlaying ? 'Pausar video' : 'Reproducir video'}
                className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-3 py-1.5 text-xs font-semibold text-tria-text transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    <span>Pausar vista</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Reanudar vista</span>
                  </>
                )}
              </button>

              <div className="flex-1 flex items-center justify-between gap-3 rounded-md bg-tria-bg border border-tria-border px-3 py-1.5 text-xs tabular-nums">
                <span className="inline-flex items-center gap-2 text-tria-muted">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isLiveActive ? 'bg-[#56D364]' : 'bg-tria-alert'
                    }`}
                  />
                  <span>
                    {isLiveActive
                      ? isMockStream
                        ? 'Flujo simulado en tiempo real'
                        : 'Stream MJPEG conectado en vivo'
                      : 'Vista en pausa por el operador'}
                  </span>
                </span>
                <span className="hidden sm:inline text-[11px] font-semibold text-tria-logo-blue">
                  {isLiveActive ? 'EN VIVO' : 'EN PAUSA'}
                </span>
              </div>
            </div>
          ) : (
            <div className="w-full flex flex-wrap items-center justify-between gap-2 rounded-md bg-tria-bg border border-tria-border px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-2 text-tria-muted">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    softwareDisabled
                      ? 'bg-tria-alert'
                      : streamError
                        ? 'bg-tria-rec'
                        : 'bg-tria-muted'
                  }`}
                />
                <span>
                  {softwareDisabled
                    ? 'Transmisión detenida a nivel software en esta línea.'
                    : streamError
                      ? 'Enlace de cámara caído o sin respuesta en red local.'
                      : 'Sin URL de cámara configurada para esta línea.'}
                </span>
              </span>
              {streamError && !softwareDisabled && (
                <button
                  type="button"
                  onClick={() => setRetryCount((prev) => prev + 1)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-tria-logo-blue hover:text-tria-text focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded"
                >
                  <RefreshCw className="w-3 h-3" />
                  Reconectar
                </button>
              )}
            </div>
          )}
        </div>

        {hasAlertControls && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-tria-border">
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-tria-dev/15 border border-tria-dev/40 text-[10px] font-bold uppercase tracking-wider text-tria-dev">
                Dev
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
                Pruebas de audio e inconsistencias
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onPlayAlertSound && (
                <button
                  type="button"
                  onClick={onPlayAlertSound}
                  className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/60 hover:border-tria-action px-3 py-1.5 text-xs font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Probar alerta
                </button>
              )}

              {onStopAlertSound && (
                <button
                  type="button"
                  onClick={onStopAlertSound}
                  disabled={!isSoundPlaying}
                  className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong disabled:opacity-40 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-semibold text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Parar sonido
                </button>
              )}

              {onSimulateError && (
                <button
                  type="button"
                  onClick={onSimulateError}
                  className="inline-flex items-center gap-1.5 rounded-md bg-tria-alert/15 hover:bg-tria-alert/25 border border-tria-alert/45 px-3 py-1.5 text-xs font-semibold text-tria-alert transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Simular error
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

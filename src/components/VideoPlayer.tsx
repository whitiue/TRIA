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
  const [progress, setProgress] = useState(68);
  const [streamError, setStreamError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const isMockStream = Boolean(streamUrl?.startsWith('mock://'));
  const hasRealStream = Boolean(streamUrl && !isMockStream);
  const isVideoFileStream = Boolean(
    streamUrl && /\.(mp4|webm|m3u8)(\?|$)/i.test(streamUrl)
  );
  const hasAlertControls = Boolean(
    onPlayAlertSound || onStopAlertSound || onSimulateError
  );

  useEffect(() => {
    setStreamError(false);
  }, [streamUrl, isPlaying, retryCount]);

  return (
    <div
      className={`rounded-2xl overflow-hidden bg-slate-950 border-2 transition-all ${
        flashBorder ? 'border-tria-rec animate-border-flash' : 'border-white/15'
      } shadow-2xl shadow-black/45`}
    >
      {/* Área principal de video */}
      <div className="relative aspect-video w-full bg-slate-950 flex items-center justify-center overflow-hidden">
        {/* HUD superior */}
        <div className="absolute top-3.5 left-3.5 right-3.5 z-10 flex items-center justify-between pointer-events-none">
          <div className="inline-flex items-center gap-2 rounded-full bg-black/70 backdrop-blur-md border border-white/15 px-3 py-1 text-xs font-bold tracking-wider text-white">
            <span
              className={`w-2.5 h-2.5 rounded-full bg-tria-rec ${
                streamUrl && isPlaying ? 'animate-pulse' : 'opacity-60'
              }`}
            />
            <span>REC</span>
          </div>

          <div className="hidden sm:inline-flex items-center gap-2 rounded-full bg-black/65 backdrop-blur-md border border-white/10 px-3 py-1 text-[11px] font-medium text-sky-200/90">
            <Camera className="w-3.5 h-3.5 text-tria-logo-blue" />
            <span>CAM-01 · 30 FPS</span>
          </div>
        </div>

        {softwareDisabled ? (
          <div className="flex flex-col items-center justify-center gap-3 text-white/70 px-4 text-center">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-400/25 flex items-center justify-center">
              <PowerOff className="w-8 h-8 text-amber-300" />
            </div>
            <p className="text-base sm:text-lg font-semibold text-white">
              Cámara deshabilitada en esta pestaña
            </p>
            <p className="text-xs text-white/55 max-w-sm">
              Deshabilitada / Apagado a nivel software. La cámara física ESP32-S3 sigue
              encendida y puedes volver a habilitarla cuando lo necesites.
            </p>
          </div>
        ) : (
          !streamUrl && (
            <div className="flex flex-col items-center justify-center gap-3 text-white/60 px-4 text-center">
              <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
                <VideoOff className="w-8 h-8 text-white/40" />
              </div>
              <p className="text-base sm:text-lg font-semibold text-white/80">
                Sin señal de cámara
              </p>
              <p className="text-xs text-white/45 max-w-xs">
                Verifica la conexión física o el endpoint configurado para esta línea.
              </p>
            </div>
          )
        )}

        {!softwareDisabled && isMockStream && (
          <div className="w-full h-full relative flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,rgba(14,116,255,0.12),transparent_60%),linear-gradient(180deg,#091224_0%,#050b16_100%)] select-none">
            {/* Cuadrícula sutil de cámara industrial */}
            <div
              className="absolute inset-0 opacity-15"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #64748b 1px, transparent 1px), linear-gradient(to bottom, #64748b 1px, transparent 1px)',
                backgroundSize: '44px 44px',
              }}
            />

            {/* Retícula de detección */}
            <div className="relative z-10 flex flex-col items-center gap-4">
              <div className="relative w-64 sm:w-80 h-36 sm:h-44 rounded-2xl border border-tria-action/50 bg-tria-panel/35 backdrop-blur-sm flex items-center justify-center gap-6 px-6 shadow-inner overflow-hidden">
                {/* Esquinas tipo visor industrial */}
                <span className="absolute top-2 left-2 w-3 h-3 border-t-2 border-l-2 border-sky-400/80" />
                <span className="absolute top-2 right-2 w-3 h-3 border-t-2 border-r-2 border-sky-400/80" />
                <span className="absolute bottom-2 left-2 w-3 h-3 border-b-2 border-l-2 border-sky-400/80" />
                <span className="absolute bottom-2 right-2 w-3 h-3 border-b-2 border-r-2 border-sky-400/80" />

                {/* Línea de escaneo */}
                {isPlaying && (
                  <div className="absolute inset-x-4 h-0.5 bg-gradient-to-r from-transparent via-sky-400/80 to-transparent animate-scan-line" />
                )}

                <div
                  className={`flex items-center gap-6 ${
                    isPlaying ? 'animate-conveyor-move' : ''
                  }`}
                >
                  {[1, 2, 3].map((bottle) => (
                    <div key={bottle} className="flex flex-col items-center">
                      <div className="w-3.5 h-2 rounded-t bg-sky-300 shadow-sm shadow-sky-400/40" />
                      <div className="w-8 h-16 rounded-md border-2 border-sky-300/85 bg-gradient-to-b from-sky-400/25 to-sky-500/10" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="inline-flex items-center gap-2 rounded-full bg-black/50 border border-white/10 px-3.5 py-1 text-xs text-white/80 font-medium">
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
            <div className="flex flex-col items-center justify-center gap-3 text-white/75 px-4 text-center">
              <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
                <VideoOff className="w-8 h-8 text-tria-rec/80" />
              </div>
              <p className="text-base sm:text-lg font-semibold text-white">
                No se pudo conectar al stream de la cámara
              </p>
              <p className="text-xs text-white/50 max-w-sm break-all">{streamUrl}</p>
              <button
                type="button"
                onClick={() => setRetryCount((prev) => prev + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-tria-action hover:bg-tria-action-hover px-3.5 py-2 text-xs font-semibold text-white transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reintentar conexión
              </button>
            </div>
          ) : !isPlaying ? (
            <div className="flex flex-col items-center justify-center gap-2 text-white/70 px-4 text-center">
              <Pause className="w-8 h-8 text-white/50" />
              <p className="text-sm font-semibold text-white/80">Transmisión pausada</p>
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

      {/* Barra de controles */}
      <div className="bg-slate-900/95 border-t border-white/10 px-4 sm:px-5 py-3.5 space-y-3">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            aria-label={isPlaying ? 'Pausar video' : 'Reproducir video'}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 flex items-center justify-center text-white transition-colors shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <input
            type="range"
            min={0}
            max={100}
            value={progress}
            onChange={(e) => setProgress(Number(e.target.value))}
            aria-label="Progreso de reproducción"
            className="tria-slider w-full"
            style={{
              background: `linear-gradient(to right, #EF4444 ${progress}%, rgba(255,255,255,0.18) ${progress}%)`,
              borderRadius: '9999px',
              height: '6px',
            }}
          />
        </div>

        {hasAlertControls && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-white/10">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
              Pruebas de audio e inconsistencias
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {onPlayAlertSound && (
                <button
                  type="button"
                  onClick={onPlayAlertSound}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-tria-action hover:bg-tria-action-hover px-3.5 py-2 text-xs sm:text-sm font-semibold text-white shadow transition-colors"
                >
                  <Volume2 className="w-4 h-4" />
                  Probar alerta
                </button>
              )}

              {onStopAlertSound && (
                <button
                  type="button"
                  onClick={onStopAlertSound}
                  disabled={!isSoundPlaying}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Parar sonido
                </button>
              )}

              {onSimulateError && (
                <button
                  type="button"
                  onClick={onSimulateError}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-tria-alert hover:bg-yellow-300 px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-950 shadow transition-colors"
                >
                  <AlertTriangle className="w-4 h-4" />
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

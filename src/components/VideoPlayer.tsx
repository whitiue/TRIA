import { AlertTriangle, Pause, Play, Square, VideoOff, Volume2 } from 'lucide-react';
import { useState } from 'react';

interface VideoPlayerProps {
  streamUrl?: string | null;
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
  flashBorder = false,
  isSoundPlaying = false,
  onPlayAlertSound,
  onStopAlertSound,
  onSimulateError,
}: VideoPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(true);
  const [progress, setProgress] = useState(68);

  const isMockStream = Boolean(streamUrl?.startsWith('mock://'));
  const hasRealStream = Boolean(streamUrl && !isMockStream);
  const hasAlertControls = Boolean(
    onPlayAlertSound || onStopAlertSound || onSimulateError
  );

  return (
    <div
      className={`rounded-2xl overflow-hidden bg-slate-950 border-2 transition-colors ${
        flashBorder ? 'border-tria-rec animate-border-flash' : 'border-white/15'
      } shadow-xl`}
    >
      {/* Área principal de video */}
      <div className="relative aspect-video w-full bg-slate-950 flex items-center justify-center overflow-hidden">
        {/* Indicador REC en esquina superior izquierda */}
        <div className="absolute top-3 left-3 z-10 inline-flex items-center gap-2 rounded-full bg-black/65 px-3 py-1 text-xs font-bold tracking-wider text-white">
          <span
            className={`w-2.5 h-2.5 rounded-full bg-tria-rec ${
              streamUrl && isPlaying ? 'animate-pulse' : 'opacity-60'
            }`}
          />
          <span>REC</span>
        </div>

        {!streamUrl && (
          <div className="flex flex-col items-center justify-center gap-3 text-white/60 px-4 text-center">
            <VideoOff className="w-12 h-12 text-white/40" />
            <p className="text-base sm:text-lg font-medium">Sin señal de cámara</p>
          </div>
        )}

        {isMockStream && (
          <div className="w-full h-full relative flex flex-col items-center justify-center bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 select-none">
            {/* Cuadrícula sutil de cámara industrial */}
            <div
              className="absolute inset-0 opacity-15"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
                backgroundSize: '40px 40px',
              }}
            />

            {/* Retícula de detección */}
            <div className="relative z-10 flex flex-col items-center gap-4">
              <div className="w-56 sm:w-72 h-32 sm:h-40 rounded-xl border-2 border-dashed border-tria-action/70 bg-tria-panel/30 flex items-center justify-center gap-5 px-4">
                {[1, 2, 3].map((bottle) => (
                  <div
                    key={bottle}
                    className={`flex flex-col items-center transition-transform duration-700 ${
                      isPlaying ? 'translate-x-1' : ''
                    }`}
                  >
                    <div className="w-3 h-2 rounded-t bg-sky-300/90" />
                    <div className="w-7 h-16 rounded-md border-2 border-sky-300/80 bg-sky-400/20" />
                  </div>
                ))}
              </div>
              <p className="text-xs sm:text-sm text-white/75 font-medium tracking-wide">
                Cámara de línea activa — Vista simulada (
                {isPlaying ? 'En vivo' : 'Pausada'})
              </p>
            </div>
          </div>
        )}

        {hasRealStream && (
          /* TODO: Conectar reproductor real según protocolo del backend FastAPI:
             - MJPEG: <img src={streamUrl} alt="Stream de línea" className="w-full h-full object-contain" />
             - HLS: usar <video ref={videoRef} /> con hls.js
             - WebRTC: asignar MediaStream al <video> vía RTCPeerConnection
          */
          <video
            src={streamUrl ?? undefined}
            autoPlay={isPlaying}
            muted
            playsInline
            className="w-full h-full object-contain"
          />
        )}
      </div>

      {/* Barra de controles */}
      <div className="bg-slate-900/95 border-t border-white/10 px-4 py-3 space-y-3">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            aria-label={isPlaying ? 'Pausar video' : 'Reproducir video'}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors shrink-0"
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
              background: `linear-gradient(to right, #EF4444 ${progress}%, rgba(255,255,255,0.2) ${progress}%)`,
              borderRadius: '9999px',
              height: '6px',
            }}
          />
        </div>

        {hasAlertControls && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-white/10">
            {onPlayAlertSound && (
              <button
                type="button"
                onClick={onPlayAlertSound}
                className="inline-flex items-center gap-1.5 rounded-xl bg-tria-action hover:bg-tria-action-hover px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-45 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Parar sonido
              </button>
            )}

            {onSimulateError && (
              <button
                type="button"
                onClick={onSimulateError}
                className="inline-flex items-center gap-1.5 rounded-xl bg-tria-alert/90 hover:bg-tria-alert px-3.5 py-2 text-xs sm:text-sm font-bold text-tria-panel transition-colors"
              >
                <AlertTriangle className="w-4 h-4" />
                Simular error
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

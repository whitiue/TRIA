import {
  Camera,
  ClipboardCheck,
  Database,
  GraduationCap,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { env } from '../config/env';
import { getAuthHeaders } from '../services';

type DatasetSplit = 'train' | 'eval';
type DatasetCategory =
  'good' | 'mal_estado' | 'sin_tapa' | 'poco_liquido' | 'nulo_liquido';

interface DatasetCounts {
  good: number;
  mal_estado: number;
  sin_tapa: number;
  poco_liquido: number;
  nulo_liquido: number;
  total: number;
}

const EMPTY_COUNTS: DatasetCounts = {
  good: 0,
  mal_estado: 0,
  sin_tapa: 0,
  poco_liquido: 0,
  nulo_liquido: 0,
  total: 0,
};

interface PipelineStatusResponse {
  camera?: {
    status: 'conectado' | 'reconectando' | 'sin_senal';
    fps: number;
  };
  presence?: {
    has_background: boolean;
    state: string;
  };
  dataset?: {
    auto_capture_enabled: boolean;
    auto_capture_category: DatasetCategory;
    auto_capture_split?: DatasetSplit;
    counts: DatasetCounts;
    counts_by_split?: Record<DatasetSplit, DatasetCounts>;
  };
}

const CATEGORIES: Array<{ key: DatasetCategory; label: string; tone: string }> = [
  {
    key: 'good',
    label: 'Buena (good)',
    tone: 'bg-emerald-600/80 hover:bg-emerald-500',
  },
  {
    key: 'mal_estado',
    label: 'Mal estado',
    tone: 'bg-amber-600/80 hover:bg-amber-500',
  },
  {
    key: 'sin_tapa',
    label: 'Sin tapa',
    tone: 'bg-rose-600/80 hover:bg-rose-500',
  },
  {
    key: 'poco_liquido',
    label: 'Poco líquido',
    tone: 'bg-orange-600/80 hover:bg-orange-500',
  },
  {
    key: 'nulo_liquido',
    label: 'Nulo líquido',
    tone: 'bg-red-700/80 hover:bg-red-600',
  },
];

export function DatasetCapturePanel() {
  const [split, setSplit] = useState<DatasetSplit>('train');
  const [countsBySplit, setCountsBySplit] = useState<
    Record<DatasetSplit, DatasetCounts>
  >({
    train: { ...EMPTY_COUNTS },
    eval: { ...EMPTY_COUNTS },
  });
  const [cameraStatus, setCameraStatus] = useState<string>('sin_senal');
  const [cameraFps, setCameraFps] = useState<number>(0);
  const [presenceState, setPresenceState] = useState<string>('EMPTY');
  const [autoCapture, setAutoCapture] = useState(false);
  const [autoCategory, setAutoCategory] = useState<DatasetCategory>('good');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean>(false);

  const counts = countsBySplit[split] ?? EMPTY_COUNTS;

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch(`${env.apiBaseUrl}/pipeline/status`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as PipelineStatusResponse;
      setBackendOnline(true);
      if (data.camera) {
        setCameraStatus(data.camera.status);
        setCameraFps(data.camera.fps);
      }
      if (data.presence) {
        setPresenceState(data.presence.state);
      }
      if (data.dataset) {
        if (data.dataset.counts_by_split) {
          setCountsBySplit(data.dataset.counts_by_split);
        } else {
          setCountsBySplit((prev) => ({ ...prev, train: data.dataset!.counts }));
        }
        setAutoCapture(data.dataset.auto_capture_enabled);
        setAutoCategory(data.dataset.auto_capture_category);
      }
    } catch {
      setBackendOnline(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  const handleCaptureBackground = async () => {
    setFeedback(null);
    try {
      const res = await fetch(`${env.apiBaseUrl}/camera/background`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const data = (await res.json()) as { message?: string; detail?: string };
      if (!res.ok) {
        setFeedback(data.detail ?? 'No se pudo capturar el fondo.');
        return;
      }
      setFeedback(data.message ?? 'Fondo vacío guardado.');
      await refreshStatus();
    } catch {
      setFeedback('Backend local no disponible.');
    }
  };

  const handleCaptureSample = async (category: DatasetCategory) => {
    setFeedback(null);
    try {
      const res = await fetch(
        `${env.apiBaseUrl}/dataset/capture?category=${encodeURIComponent(category)}&split=${split}`,
        { method: 'POST', headers: getAuthHeaders() }
      );
      const data = (await res.json()) as {
        saved?: boolean;
        message?: string;
        detail?: string;
        filename?: string;
        counts?: DatasetCounts;
        counts_by_split?: Record<DatasetSplit, DatasetCounts>;
      };
      if (!res.ok) {
        setFeedback(data.detail ?? 'No se pudo capturar la imagen.');
        return;
      }
      if (data.counts_by_split) {
        setCountsBySplit(data.counts_by_split);
      } else if (data.counts) {
        setCountsBySplit((prev) => ({ ...prev, [split]: data.counts! }));
      }
      setFeedback(
        data.saved
          ? `[${split === 'train' ? 'Entrenamiento' : 'Examen'}] Guardada: ${data.filename}`
          : (data.message ?? 'Imagen omitida (duplicada).')
      );
    } catch {
      setFeedback('Backend local no disponible.');
    }
  };

  const handleToggleAutoCapture = async (
    nextEnabled: boolean,
    nextCategory: DatasetCategory,
    nextSplit: DatasetSplit = split
  ) => {
    try {
      const res = await fetch(`${env.apiBaseUrl}/dataset/auto-capture`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: nextEnabled,
          category: nextCategory,
          split: nextSplit,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        auto_capture_enabled: boolean;
        auto_capture_category: DatasetCategory;
        counts: DatasetCounts;
        counts_by_split?: Record<DatasetSplit, DatasetCounts>;
      };
      setAutoCapture(data.auto_capture_enabled);
      setAutoCategory(data.auto_capture_category);
      if (data.counts_by_split) {
        setCountsBySplit(data.counts_by_split);
      }
    } catch {
      setFeedback('Backend local no disponible.');
    }
  };

  const handleSplitChange = (nextSplit: DatasetSplit) => {
    setSplit(nextSplit);
    setFeedback(null);
    if (autoCapture) {
      void handleToggleAutoCapture(true, autoCategory, nextSplit);
    }
  };

  const handleResetDataset = async () => {
    setFeedback(null);
    try {
      const res = await fetch(`${env.apiBaseUrl}/dataset/reset?split=${split}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        setFeedback('No se pudo reiniciar el dataset.');
        return;
      }
      const data = (await res.json()) as {
        deleted: number;
        counts: DatasetCounts;
        counts_by_split?: Record<DatasetSplit, DatasetCounts>;
      };
      if (data.counts_by_split) {
        setCountsBySplit(data.counts_by_split);
      } else {
        setCountsBySplit((prev) => ({ ...prev, [split]: data.counts }));
      }
      const label = split === 'train' ? 'Entrenamiento' : 'Examen';
      setFeedback(`${label} reiniciado a 0 (${data.deleted} imágenes eliminadas).`);
    } catch {
      setFeedback('Backend local no disponible.');
    }
  };

  const statusBadgeClass =
    cameraStatus === 'conectado'
      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
      : cameraStatus === 'reconectando'
        ? 'bg-amber-500/20 text-amber-300 border-amber-400/30'
        : 'bg-rose-500/20 text-rose-300 border-rose-400/30';

  return (
    <div className="rounded-2xl bg-slate-900/80 border border-white/15 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Database className="w-4 h-4 text-sky-400 shrink-0" />
          <span>DATASET &amp; FOTOS</span>
        </div>
        <button
          type="button"
          onClick={() => void refreshStatus()}
          aria-label="Actualizar estado"
          className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white/80"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Selector de carpeta destino: Entrenamiento (train) vs Examen (eval) */}
      <div
        role="group"
        aria-label="Destino del dataset"
        className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/70 border border-white/10 p-1"
      >
        <button
          type="button"
          onClick={() => handleSplitChange('train')}
          aria-pressed={split === 'train'}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
            split === 'train'
              ? 'bg-tria-action text-white shadow'
              : 'text-white/65 hover:text-white hover:bg-white/5'
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5 shrink-0" />
          <span>Entrenar</span>
          <span className="rounded bg-black/25 px-1.5 py-0.5 text-[10px] tabular-nums">
            {countsBySplit.train.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleSplitChange('eval')}
          aria-pressed={split === 'eval'}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
            split === 'eval'
              ? 'bg-violet-600 text-white shadow'
              : 'text-white/65 hover:text-white hover:bg-white/5'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
          <span>Examen</span>
          <span className="rounded bg-black/25 px-1.5 py-0.5 text-[10px] tabular-nums">
            {countsBySplit.eval.total}
          </span>
        </button>
      </div>

      <p className="text-[11px] text-sky-200/75 text-center">
        Guardando en:{' '}
        <code className="text-white">
          dataset/{split === 'train' ? 'train' : 'eval'}/
        </code>
      </p>

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <span
          className={`px-2 py-0.5 rounded-full border font-medium ${statusBadgeClass}`}
        >
          {backendOnline ? `${cameraStatus} · ${cameraFps} FPS` : 'backend offline'}
        </span>
        <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-sky-200">
          ROI: {presenceState}
        </span>
      </div>

      <button
        type="button"
        onClick={() => void handleCaptureBackground()}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600/85 hover:bg-sky-500 px-3 py-2 text-xs font-semibold text-white transition-colors"
      >
        <Camera className="w-3.5 h-3.5" />
        Capturar fondo vacío
      </button>

      <div className="space-y-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => void handleCaptureSample(cat.key)}
            className={`w-full rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-white transition-colors ${cat.tone}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span>{cat.label}</span>
              <span className="rounded-md bg-black/30 px-2 py-0.5 tabular-nums">
                {counts[cat.key]}
              </span>
            </div>
          </button>
        ))}
      </div>

      <div className="space-y-2 pt-2 border-t border-white/10 text-xs text-white/80">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={autoCapture}
            onChange={(e) =>
              void handleToggleAutoCapture(e.target.checked, autoCategory)
            }
            className="rounded"
          />
          <span>Auto-capturar al detectar botella</span>
        </label>

        <select
          value={autoCategory}
          onChange={(e) =>
            void handleToggleAutoCapture(autoCapture, e.target.value as DatasetCategory)
          }
          className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-white"
        >
          {CATEGORIES.map((cat) => (
            <option key={cat.key} value={cat.key}>
              Auto ({split}): {cat.label}
            </option>
          ))}
        </select>

        <div className="flex items-center justify-between pt-1">
          <span className="text-white/60 tabular-nums">
            Total ({split === 'train' ? 'Entrenar' : 'Examen'}): {counts.total}
          </span>
          <button
            type="button"
            onClick={() => void handleResetDataset()}
            className="inline-flex items-center gap-1 rounded-lg bg-rose-950/70 hover:bg-rose-800/80 border border-rose-500/30 px-2.5 py-1 text-[11px] font-semibold text-rose-200 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            Reiniciar a 0
          </button>
        </div>
      </div>

      {feedback && (
        <p className="text-[11px] text-sky-200 bg-sky-950/50 border border-sky-400/20 rounded-lg px-2.5 py-1.5 break-words">
          {feedback}
        </p>
      )}
    </div>
  );
}

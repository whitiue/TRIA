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
  'good' | 'mal_estado' | 'sin_tapa' | 'sin_sello' | 'poco_liquido' | 'nulo_liquido';

interface DatasetCounts {
  good: number;
  mal_estado: number;
  sin_tapa: number;
  sin_sello: number;
  poco_liquido: number;
  nulo_liquido: number;
  total: number;
}

const EMPTY_COUNTS: DatasetCounts = {
  good: 0,
  mal_estado: 0,
  sin_tapa: 0,
  sin_sello: 0,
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

const CATEGORIES: Array<{ key: DatasetCategory; label: string; dot: string }> = [
  {
    key: 'good',
    label: 'Buena (good)',
    dot: 'bg-[#56D364]',
  },
  {
    key: 'mal_estado',
    label: 'Mal estado',
    dot: 'bg-tria-alert',
  },
  {
    key: 'sin_tapa',
    label: 'Sin tapa',
    dot: 'bg-tria-rec',
  },
  {
    key: 'sin_sello',
    label: 'Sin sello',
    dot: 'bg-[#D2A8FF]',
  },
  {
    key: 'poco_liquido',
    label: 'Poco líquido',
    dot: 'bg-[#F0883E]',
  },
  {
    key: 'nulo_liquido',
    label: 'Nulo líquido',
    dot: 'bg-[#FF7B72]',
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
      ? 'bg-tria-arrow-bg/10 text-[#56D364] border-tria-arrow-bg/35'
      : cameraStatus === 'reconectando'
        ? 'bg-tria-alert/15 text-tria-alert border-tria-alert/35'
        : 'bg-tria-rec/10 text-[#FF7B72] border-tria-rec/35';

  return (
    <aside
      aria-label="Panel Modo Dev y Entrenamiento"
      className="rounded-lg bg-tria-panel border border-tria-dev/45 p-4 space-y-3.5"
    >
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-tria-border">
        <div className="flex items-center gap-2 text-xs font-bold text-tria-text tracking-wider">
          <Database className="w-4 h-4 text-tria-dev shrink-0" />
          <span>DATASET &amp; FOTOS</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded bg-tria-dev/15 border border-tria-dev/40 text-[10px] font-bold uppercase tracking-wider text-tria-dev">
            Dev Mode
          </span>
          <button
            type="button"
            onClick={() => void refreshStatus()}
            aria-label="Actualizar estado"
            className="p-1.5 rounded-md bg-tria-bg hover:bg-tria-elevated border border-tria-border text-tria-muted hover:text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Selector de carpeta destino: Entrenamiento (train) vs Examen (eval) */}
      <div
        role="group"
        aria-label="Destino del dataset"
        className="grid grid-cols-2 rounded-md bg-tria-bg border border-tria-border divide-x divide-tria-border overflow-hidden"
      >
        <button
          type="button"
          onClick={() => handleSplitChange('train')}
          aria-pressed={split === 'train'}
          className={`inline-flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
            split === 'train'
              ? 'bg-tria-action/20 text-tria-logo-blue'
              : 'text-tria-muted hover:text-tria-text'
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5 shrink-0" />
          <span>Entrenar</span>
          <span className="rounded bg-tria-panel border border-tria-border px-1.5 py-0.5 text-[10px] tabular-nums">
            {countsBySplit.train.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleSplitChange('eval')}
          aria-pressed={split === 'eval'}
          className={`inline-flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-dev ${
            split === 'eval'
              ? 'bg-tria-dev/20 text-tria-dev'
              : 'text-tria-muted hover:text-tria-text'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
          <span>Examen</span>
          <span className="rounded bg-tria-panel border border-tria-border px-1.5 py-0.5 text-[10px] tabular-nums">
            {countsBySplit.eval.total}
          </span>
        </button>
      </div>

      <p className="text-xs text-tria-muted text-center">
        Destino:{' '}
        <span className="text-tria-text font-semibold tabular-nums">
          dataset/{split === 'train' ? 'train' : 'eval'}/
        </span>
      </p>

      <div className="flex flex-wrap gap-1.5 text-xs">
        <span
          className={`px-2 py-0.5 rounded-md border font-medium tabular-nums ${statusBadgeClass}`}
        >
          {backendOnline ? `${cameraStatus} · ${cameraFps} FPS` : 'backend offline'}
        </span>
        <span className="px-2 py-0.5 rounded-md bg-tria-bg border border-tria-border text-tria-logo-blue font-semibold tabular-nums">
          ROI: {presenceState}
        </span>
      </div>

      <button
        type="button"
        onClick={() => void handleCaptureBackground()}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/65 hover:border-tria-action px-3 py-2 text-xs font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
      >
        <Camera className="w-3.5 h-3.5" />
        Capturar fondo vacío
      </button>

      <div className="rounded-md border border-tria-border divide-y divide-tria-border overflow-hidden bg-tria-bg">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => void handleCaptureSample(cat.key)}
            className="w-full hover:bg-tria-elevated px-3 py-2 text-left text-xs font-semibold text-tria-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${cat.dot}`} />
                {cat.label}
              </span>
              <span className="text-xs font-bold text-tria-muted tabular-nums">
                {counts[cat.key]}
              </span>
            </div>
          </button>
        ))}
      </div>

      <div className="space-y-2.5 pt-2.5 border-t border-tria-border text-xs text-tria-muted">
        <label className="flex items-center gap-2 cursor-pointer text-tria-text">
          <input
            type="checkbox"
            checked={autoCapture}
            onChange={(e) =>
              void handleToggleAutoCapture(e.target.checked, autoCategory)
            }
            className="rounded border-tria-border-strong bg-tria-bg accent-tria-action focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
          />
          <span>Auto-capturar al detectar botella</span>
        </label>

        <select
          value={autoCategory}
          onChange={(e) =>
            void handleToggleAutoCapture(autoCapture, e.target.value as DatasetCategory)
          }
          className="w-full rounded-md bg-tria-bg border border-tria-border focus:border-tria-logo-blue px-2.5 py-1.5 text-tria-text focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
        >
          {CATEGORIES.map((cat) => (
            <option key={cat.key} value={cat.key}>
              Auto ({split}): {cat.label}
            </option>
          ))}
        </select>

        <div className="text-xs text-tria-muted tabular-nums">
          Total ({split === 'train' ? 'Entrenar' : 'Examen'}):{' '}
          <strong className="text-tria-text">{counts.total}</strong>
        </div>

        {/* Acción destructiva aislada con espacio y borde discontinuo */}
        <div className="pt-3 mt-3 border-t border-tria-border flex justify-end">
          <button
            type="button"
            onClick={() => void handleResetDataset()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-transparent hover:bg-tria-rec/10 border border-dashed border-tria-rec/55 px-3 py-2 text-xs font-semibold text-[#FF7B72] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-rec"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Reiniciar a 0
          </button>
        </div>
      </div>

      {feedback && (
        <p className="text-xs text-tria-logo-blue bg-tria-bg border border-tria-border-strong rounded-md px-2.5 py-1.5 break-words tabular-nums">
          {feedback}
        </p>
      )}
    </aside>
  );
}

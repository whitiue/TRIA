import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { systemService } from '../services';
import type { DetectorStorageStatus } from '../types';

interface ModelFolderControlsProps {
  compact?: boolean;
  onModelChanged?: () => void;
}

const VALID_MODEL_FILENAMES = new Set([
  'patchcore.onnx',
  'defect_classifier.onnx',
  'model_meta.json',
]);

export function ModelFolderControls({
  compact = false,
  onModelChanged,
}: ModelFolderControlsProps) {
  const [status, setStatus] = useState<DetectorStorageStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await systemService.getDetectorStorage();
      setStatus(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleImportFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (fileList.length === 0) return;

    const matching = fileList.filter((file) =>
      VALID_MODEL_FILENAMES.has(file.name.toLowerCase())
    );
    if (matching.length === 0) {
      setFeedback({
        kind: 'error',
        message:
          'La selección no contiene patchcore.onnx, defect_classifier.onnx ni model_meta.json.',
      });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await systemService.importDetectorFolder(matching);
      setStatus(res);
      setFeedback({
        kind: 'success',
        message: `Modelo cargado en caliente (${res.imported_files.join(', ')}).`,
      });
      onModelChanged?.();
    } catch (err) {
      setFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudieron importar los archivos del modelo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReload = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await systemService.reloadDetector();
      setStatus(res);
      setFeedback({
        kind: res.fallback_active ? 'error' : 'success',
        message: res.fallback_active
          ? (res.warning ?? 'No se encontró un modelo ONNX válido en models/.')
          : `Detector recargado (${res.active_detector_type.toUpperCase()} activo).`,
      });
      onModelChanged?.();
    } catch (err) {
      setFeedback({
        kind: 'error',
        message:
          err instanceof Error ? err.message : 'No se pudo recargar el detector.',
      });
    } finally {
      setBusy(false);
    }
  };

  const folderInputAttrs = {
    webkitdirectory: '',
    directory: '',
  } as Record<string, string>;

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={(e) => void handleImportFiles(e)}
        className="hidden"
        aria-label="Seleccionar carpeta de modelo"
        {...folderInputAttrs}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept=".onnx,.json"
        onChange={(e) => void handleImportFiles(e)}
        className="hidden"
        aria-label="Seleccionar archivos de modelo"
      />

      {status?.fallback_active && status.warning && (
        <div className="rounded-md border border-tria-alert/40 bg-tria-alert/10 px-3.5 py-2.5 text-xs text-tria-alert flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{status.warning}</span>
        </div>
      )}

      {!compact && status && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-md bg-tria-bg border border-tria-border p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
              Carpeta de modelos
            </p>
            <p className="text-tria-text font-medium break-all select-all">
              {status.models_dir}
            </p>
          </div>
          <div className="rounded-md bg-tria-bg border border-tria-border p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
              Carpeta de datos local
            </p>
            <p className="text-tria-text font-medium break-all select-all">
              {status.data_dir}
            </p>
          </div>
        </div>
      )}

      {status && (
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span
            className={`px-2 py-0.5 rounded border font-semibold uppercase ${
              status.active_detector_type === 'onnx'
                ? 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
                : status.fallback_active
                  ? 'bg-tria-alert/15 border-tria-alert/40 text-tria-alert'
                  : 'bg-tria-bg border-tria-border text-tria-muted'
            }`}
          >
            {status.active_detector_type === 'onnx'
              ? 'ONNX activo'
              : status.fallback_active
                ? 'Modo seguro (falta modelo)'
                : 'Mock'}
          </span>
          <span className="text-tria-muted">
            patchcore.onnx:{' '}
            <strong
              className={
                status.onnx_model_exists ? 'text-[#56D364]' : 'text-tria-alert'
              }
            >
              {status.onnx_model_exists ? 'Sí' : 'No'}
            </strong>
          </span>
          <span className="text-tria-muted">
            defect_classifier.onnx:{' '}
            <strong
              className={
                status.classifier_model_exists ? 'text-[#56D364]' : 'text-tria-muted'
              }
            >
              {status.classifier_model_exists ? 'Sí' : 'No'}
            </strong>
          </span>
          <span className="text-tria-muted">
            model_meta.json:{' '}
            <strong
              className={status.meta_exists ? 'text-[#56D364]' : 'text-tria-muted'}
            >
              {status.meta_exists ? 'Sí' : 'No'}
            </strong>
          </span>
        </div>
      )}

      {loading && !status && (
        <p className="text-xs text-tria-muted">Consultando estado de modelos...</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => folderInputRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-tria-action/15 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action px-3 py-1.5 text-xs font-semibold text-tria-logo-blue hover:text-white disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>Cargar carpeta de modelo</span>
        </button>

        <button
          type="button"
          onClick={() => filesInputRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-3 py-1.5 text-xs font-semibold text-tria-text disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Seleccionar archivos</span>
        </button>

        <button
          type="button"
          onClick={() => void handleReload()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-tria-elevated hover:bg-[#232A37] border border-tria-border-strong px-3 py-1.5 text-xs font-semibold text-tria-text disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          <span>Recargar modelo</span>
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
            feedback.kind === 'error'
              ? 'bg-tria-rec/10 border-tria-rec/40 text-[#FF7B72]'
              : 'bg-tria-arrow-bg/10 border-tria-arrow-bg/40 text-[#56D364]'
          }`}
        >
          {feedback.kind === 'success' && (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}
    </div>
  );
}

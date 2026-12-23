import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { systemService } from '../services';
import type { DetectorStorageStatus } from '../types';
import { ModelFolderControls } from './ModelFolderControls';

function buildStorage(
  overrides: Partial<DetectorStorageStatus> = {}
): DetectorStorageStatus {
  return {
    data_dir: 'C:\\Users\\Test\\AppData\\Local\\TRIA',
    models_dir: 'C:\\Users\\Test\\AppData\\Local\\TRIA\\models',
    active_profile: 'default',
    detector_type: 'onnx',
    active_detector_type: 'mock',
    fallback_active: true,
    warning: 'No se encontró patchcore.onnx en models/.',
    onnx_model_exists: false,
    classifier_model_exists: false,
    meta_exists: false,
    threshold: 0.5,
    ...overrides,
  };
}

describe('ModelFolderControls', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra ruta de models/, aviso de modo seguro y recarga el modelo', async () => {
    const user = userEvent.setup();
    vi.spyOn(systemService, 'getDetectorStorage').mockResolvedValue(buildStorage());
    const reloadSpy = vi.spyOn(systemService, 'reloadDetector').mockResolvedValue(
      buildStorage({
        active_detector_type: 'onnx',
        fallback_active: false,
        warning: null,
        onnx_model_exists: true,
        classifier_model_exists: true,
        meta_exists: true,
      })
    );
    const onModelChanged = vi.fn();

    render(<ModelFolderControls onModelChanged={onModelChanged} />);

    expect(
      await screen.findByText('C:\\Users\\Test\\AppData\\Local\\TRIA\\models')
    ).toBeInTheDocument();
    expect(screen.getByText(/modo seguro \(falta modelo\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /recargar modelo/i }));

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
    expect(onModelChanged).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/detector recargado \(onnx activo\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText('ONNX activo')).toBeInTheDocument();
  });

  it('importa archivos válidos de la carpeta models/ y rechaza carpetas sin modelo', async () => {
    vi.spyOn(systemService, 'getDetectorStorage').mockResolvedValue(buildStorage());
    const importSpy = vi
      .spyOn(systemService, 'importDetectorFolder')
      .mockResolvedValue({
        ok: true,
        imported_files: ['patchcore.onnx', 'model_meta.json'],
        profile: 'default',
        ...buildStorage({
          active_detector_type: 'onnx',
          fallback_active: false,
          warning: null,
          onnx_model_exists: true,
          meta_exists: true,
        }),
      });

    render(<ModelFolderControls />);
    await screen.findByText('C:\\Users\\Test\\AppData\\Local\\TRIA\\models');

    const input = screen.getByLabelText(/seleccionar carpeta de modelo/i);

    // Archivo irrelevante
    const badFile = new File(['hola'], 'readme.txt', { type: 'text/plain' });
    await act(async () => {
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [badFile],
      });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /no contiene patchcore\.onnx/i
    );
    expect(importSpy).not.toHaveBeenCalled();

    // Archivos válidos
    const patchFile = new File(['onnx'], 'patchcore.onnx', {
      type: 'application/octet-stream',
    });
    const metaFile = new File(['{}'], 'model_meta.json', {
      type: 'application/json',
    });
    await act(async () => {
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [patchFile, metaFile],
      });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await waitFor(() => {
      expect(importSpy).toHaveBeenCalledWith([patchFile, metaFile]);
    });
    expect(await screen.findByText(/modelo cargado en caliente/i)).toBeInTheDocument();
  });
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { systemService } from '../services';
import type { BottleDetectionEvent, DetectorMetaResponse } from '../types';
import { LiveCalibrationPanel } from './LiveCalibrationPanel';

function buildMetaResponse(
  overrides: Partial<DetectorMetaResponse> = {}
): DetectorMetaResponse {
  return {
    available: true,
    detector_type: 'onnx',
    active_profile: 'default',
    threshold: 0.5,
    suggested_threshold: 0.42,
    calibrated_threshold: null,
    decision_strategy: 'hybrid',
    onnx_model_exists: true,
    classifier_model_exists: true,
    meta_path: 'models/model_meta.json',
    dataset_counts: {
      train: {
        good: 20,
        mal_estado: 20,
        sin_tapa: 20,
        sin_sello: 20,
        poco_liquido: 20,
        nulo_liquido: 20,
        total: 120,
      },
      eval: {
        good: 10,
        mal_estado: 10,
        sin_tapa: 10,
        sin_sello: 10,
        poco_liquido: 10,
        nulo_liquido: 10,
        total: 60,
      },
    },
    meta: {
      trained_at: '2026-12-20T10:00:00Z',
      profile: 'default',
      device_used: 'cuda',
      classes: ['good', 'sin_tapa'],
      input_size: [224, 224],
      suggested_threshold: 0.42,
      calibrated_threshold: null,
      train_counts: { good: 20 },
      eval_counts: { good: 10 },
    },
    ...overrides,
  };
}

describe('LiveCalibrationPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra score en vivo por WebSocket, simula vista previa con slider y guarda/restablece el umbral', async () => {
    const user = userEvent.setup();
    let bottleListener: ((bottle: BottleDetectionEvent) => void) | null = null;

    vi.spyOn(systemService, 'getDetectorMeta').mockResolvedValue(
      buildMetaResponse({ threshold: 0.42, suggested_threshold: 0.42 })
    );
    vi.spyOn(systemService, 'subscribeBottleDetections').mockImplementation(
      (_lineId, cb) => {
        bottleListener = cb;
        return () => {
          bottleListener = null;
        };
      }
    );
    const updateSpy = vi
      .spyOn(systemService, 'updateDetectorThreshold')
      .mockImplementation(async (thr) => ({
        ok: true,
        threshold: thr ?? 0.42,
        calibrated_threshold: thr,
        suggested_threshold: 0.42,
        detector_type: 'onnx',
        active_profile: 'default',
      }));
    const onThresholdUpdated = vi.fn();

    render(<LiveCalibrationPanel lineId="1" onThresholdUpdated={onThresholdUpdated} />);

    // Carga umbral inicial (0.42)
    await waitFor(() => {
      expect(screen.getByLabelText(/valor numérico de umbral/i)).toHaveValue(0.42);
    });

    // Llegan botellas en vivo por WebSocket
    act(() => {
      bottleListener?.({
        id: 'bot-1',
        lineId: '1',
        timestamp: '2026-12-22T15:00:01.000Z',
        status: 'correcta',
        defectType: null,
        score: 0.21,
      });
      bottleListener?.({
        id: 'bot-2',
        lineId: '1',
        timestamp: '2026-12-22T15:00:05.000Z',
        status: 'defectuosa',
        defectType: 'Sin tapa',
        score: 0.55,
      });
    });

    expect(screen.getAllByText('0.550').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/defecto: sin tapa/i)).toBeInTheDocument();
    expect(screen.getByText('Historial reciente (2/15)')).toBeInTheDocument();

    // Mover slider a 0.65: la botella con score 0.55 ahora previsualiza como Buena (cambia)
    const slider = screen.getByLabelText(/control deslizante de umbral/i);
    fireEvent.change(slider, { target: { value: '0.65' } });

    expect(screen.getByText(/con 0\.65: buena/i)).toBeInTheDocument();
    expect(screen.getByText(/vista previa con 0\.65:/i)).toBeInTheDocument();
    expect(screen.getByText('(cambia)')).toBeInTheDocument();

    // Guardar umbral calibrado
    await user.click(screen.getByRole('button', { name: /guardar umbral calibrado/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(0.65);
    });
    expect(onThresholdUpdated).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/umbral calibrado guardado en 0\.65/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Personalizado (0.65)')).toBeInTheDocument();

    // Restablecer al sugerido
    await user.click(screen.getByRole('button', { name: /restablecer al sugerido/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(null);
    });
    expect(onThresholdUpdated).toHaveBeenCalledTimes(2);
    expect(
      await screen.findByText(/umbral restablecido al sugerido \(0\.42\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/sin calibrar/i)).toBeInTheDocument();
  });

  it('mantiene como máximo 15 botellas en historial y muestra errores del servidor', async () => {
    const user = userEvent.setup();
    let bottleListener: ((bottle: BottleDetectionEvent) => void) | null = null;

    vi.spyOn(systemService, 'getDetectorMeta').mockResolvedValue(buildMetaResponse());
    vi.spyOn(systemService, 'subscribeBottleDetections').mockImplementation(
      (_lineId, cb) => {
        bottleListener = cb;
        return () => {
          bottleListener = null;
        };
      }
    );
    vi.spyOn(systemService, 'updateDetectorThreshold').mockRejectedValue(
      new Error(
        'Solo el rol admin puede acceder a herramientas de desarrollo en modo web.'
      )
    );

    render(<LiveCalibrationPanel lineId="1" />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /guardar umbral calibrado/i })
      ).toBeEnabled();
    });

    act(() => {
      for (let i = 1; i <= 18; i += 1) {
        bottleListener?.({
          id: `bot-${i}`,
          lineId: '1',
          timestamp: `2026-12-22T15:00:${String(i).padStart(2, '0')}.000Z`,
          status: i % 2 === 0 ? 'defectuosa' : 'correcta',
          defectType: i % 2 === 0 ? 'Mal estado' : null,
          score: Number((0.1 + i * 0.04).toFixed(3)),
        });
      }
    });

    expect(screen.getByText('Historial reciente (15/15)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /guardar umbral calibrado/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/solo el rol admin/i);
  });
});

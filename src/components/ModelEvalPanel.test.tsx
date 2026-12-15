import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { systemService } from '../services';
import type { DetectorMetaResponse } from '../types';
import { ModelEvalPanel } from './ModelEvalPanel';

const EMPTY_COUNTS = {
  good: 150,
  mal_estado: 0,
  sin_tapa: 150,
  sin_sello: 0,
  poco_liquido: 150,
  nulo_liquido: 150,
  total: 600,
};

describe('ModelEvalPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra estado pendiente y faltantes de dataset cuando no existe model_meta.json', async () => {
    const emptyResponse: DetectorMetaResponse = {
      available: false,
      detector_type: 'mock',
      active_profile: 'default',
      threshold: 0.5,
      decision_strategy: 'hybrid',
      onnx_model_exists: false,
      classifier_model_exists: false,
      meta_path: 'models/model_meta.json',
      dataset_counts: {
        train: { ...EMPTY_COUNTS },
        eval: {
          good: 0,
          mal_estado: 0,
          sin_tapa: 149,
          sin_sello: 0,
          poco_liquido: 150,
          nulo_liquido: 0,
          total: 299,
        },
      },
      meta: null,
    };

    vi.spyOn(systemService, 'getDetectorMeta').mockResolvedValue(emptyResponse);

    render(<ModelEvalPanel />);

    expect(
      await screen.findByText(/aún no hay resultados en models\/model_meta\.json/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/clases incompletas detectadas/i)).toBeInTheDocument();
    expect(screen.getByText('Sin sello')).toBeInTheDocument();
    expect(screen.getByText('Mal estado')).toBeInTheDocument();
    expect(screen.getByText(/sin muestras en eval\/good/i)).toBeInTheDocument();
  });

  it('muestra métricas reales por categoría y matriz de confusión desde model_meta.json', async () => {
    const populatedResponse: DetectorMetaResponse = {
      available: true,
      detector_type: 'onnx',
      active_profile: 'default',
      threshold: 0.5,
      decision_strategy: 'hybrid',
      onnx_model_exists: true,
      classifier_model_exists: true,
      meta_path: 'models/model_meta.json',
      dataset_counts: {
        train: { ...EMPTY_COUNTS, mal_estado: 40, sin_sello: 40, total: 680 },
        eval: {
          good: 40,
          mal_estado: 20,
          sin_tapa: 149,
          sin_sello: 20,
          poco_liquido: 150,
          nulo_liquido: 40,
          total: 419,
        },
      },
      meta: {
        trained_at: '2026-12-14T22:30:00Z',
        profile: 'default',
        device_used: 'cuda',
        classes: [
          'good',
          'mal_estado',
          'sin_tapa',
          'sin_sello',
          'poco_liquido',
          'nulo_liquido',
        ],
        input_size: [224, 224],
        suggested_threshold: 0.5,
        calibrated_threshold: null,
        train_counts: { ...EMPTY_COUNTS, mal_estado: 40, sin_sello: 40, total: 680 },
        eval_counts: {
          good: 40,
          mal_estado: 20,
          sin_tapa: 149,
          sin_sello: 20,
          poco_liquido: 150,
          nulo_liquido: 40,
          total: 419,
        },
        eval_metrics: {
          good_eval: {
            total: 40,
            false_positives: 1,
            false_positive_rate: 0.025,
            score_min: 0.04,
            score_mean: 0.18,
            score_max: 0.53,
          },
          by_category: {
            good: {
              key: 'good',
              label: 'Buena',
              count: 40,
              detected_as_defect: 1,
              classified_exact: 39,
              recall_anomaly: 0.975,
              recall_exact: 0.975,
              score_min: 0.04,
              score_mean: 0.18,
              score_max: 0.53,
              missing_eval: false,
            },
            sin_tapa: {
              key: 'sin_tapa',
              label: 'Sin tapa',
              count: 149,
              detected_as_defect: 147,
              classified_exact: 146,
              recall_anomaly: 0.9866,
              recall_exact: 0.9799,
              score_min: 0.45,
              score_mean: 0.88,
              score_max: 0.99,
              missing_eval: false,
            },
          },
          confusion_matrix: {
            row_labels: ['good', 'sin_tapa'],
            row_display_labels: ['Buena', 'Sin tapa'],
            col_labels: ['good', 'sin_tapa'],
            col_display_labels: ['Buena', 'Sin tapa'],
            matrix: [
              [39, 1],
              [2, 147],
            ],
          },
          overall: {
            eval_total: 419,
            anomaly_accuracy: 0.98,
            anomaly_recall_defects: 0.985,
            classification_accuracy: 0.972,
            macro_recall_defect: 0.96,
            false_positive_rate: 0.025,
          },
        },
      },
    };

    vi.spyOn(systemService, 'getDetectorMeta').mockResolvedValue(populatedResponse);

    render(<ModelEvalPanel />);

    expect(await screen.findByText('1 / 40 (2.5%)')).toBeInTheDocument();
    expect(screen.getByText('98.5%')).toBeInTheDocument();
    expect(screen.getByText('97.2%')).toBeInTheDocument();
    expect(screen.getByText(/matriz de confusión/i)).toBeInTheDocument();
    expect(screen.getByText('147')).toBeInTheDocument();
    expect(screen.getByText('0.45 / 0.88 / 0.99')).toBeInTheDocument();
  });
});

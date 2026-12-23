import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  alertsService,
  configService,
  metricsService,
  systemService,
} from '../services';
import type { Alert, BottleDetectionEvent, LineConfig, Metrics } from '../types';
import { LineMetricsSummary } from './LineMetricsSummary';

function buildMetrics(overrides: Partial<Metrics> = {}): Metrics {
  return {
    range: {
      preset: 'today',
      start: '2026-12-22T00:00:00.000Z',
      end: '2026-12-22T23:59:59.999Z',
    },
    scheduledMinutes: 480,
    elapsedScheduledMinutes: 240,
    totalBottles: 100,
    goodBottles: 95,
    defectiveBottles: 5,
    capacity: {
      bottlesPerMin: 25.4,
      bottlesPerHour: 1524,
      nominalPercent: 50.8,
    },
    qualityPercent: 95.0,
    waste: {
      defectiveCount: 5,
      defectivePercent: 5.0,
      costMxn: 22.5,
    },
    times: {
      avgPaceSeconds: 2.1,
      maxPaceSeconds: 4.5,
      avgAlertLatencySeconds: 1.4,
      maxAlertLatencySeconds: 2.3,
      avgOperatorReactionSeconds: 12.0,
      unattendedAlertsCount: 1,
    },
    stops: {
      count: 2,
      totalSeconds: 95,
      longestSeconds: 60,
      ongoingStop: null,
      items: [],
    },
    oee: {
      availabilityPercent: 99.3,
      performancePercent: 50.8,
      qualityPercent: 95.0,
      overallPercent: 47.9,
    },
    charts: {
      productionByInterval: [],
      qualityOverTime: [],
      defectsByType: [],
    },
    missingConfig: {
      nominalSpeed: false,
      costPerBottle: false,
      shifts: false,
      stopThreshold: false,
    },
    ...overrides,
  };
}

function buildConfig(overrides: Partial<LineConfig> = {}): LineConfig {
  return {
    lineId: '1',
    nominalSpeedPerMin: 50,
    costPerBottle: 4.5,
    currency: 'MXN',
    stopThresholdSeconds: 30,
    shifts: [
      {
        id: 'shift-1',
        name: 'Matutino',
        startTime: '07:00',
        endTime: '15:00',
        days: [1, 2, 3, 4, 5],
      },
    ],
    enabledMetrics: {
      oee: true,
      quality: true,
      waste: true,
      capacity: true,
      stops: true,
      times: true,
    },
    ...overrides,
  };
}

describe('LineMetricsSummary', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra solo las métricas habilitadas en enabledMetrics y el enlace a indicadores completos', async () => {
    vi.spyOn(configService, 'getConfig').mockResolvedValue(
      buildConfig({
        enabledMetrics: {
          oee: true,
          quality: true,
          waste: true,
          capacity: false,
          stops: false,
          times: false,
        },
      })
    );
    vi.spyOn(metricsService, 'getPresetRange').mockResolvedValue({
      preset: 'today',
      start: '2026-12-22T00:00:00.000Z',
      end: '2026-12-22T23:59:59.999Z',
    });
    vi.spyOn(metricsService, 'getMetrics').mockResolvedValue(buildMetrics());

    render(
      <MemoryRouter>
        <LineMetricsSummary lineId="1" />
      </MemoryRouter>
    );

    expect(await screen.findByLabelText('Calidad')).toBeInTheDocument();
    expect(screen.getByText('95.0%')).toBeInTheDocument();
    expect(screen.getByLabelText('Desperdicio')).toBeInTheDocument();
    expect(screen.getByText('$22.50 MXN')).toBeInTheDocument();
    expect(screen.getByLabelText('OEE')).toBeInTheDocument();
    expect(screen.getByText('47.9%')).toBeInTheDocument();

    expect(screen.queryByLabelText('Capacidad')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Paros')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tiempos')).not.toBeInTheDocument();

    const fullLink = screen.getByRole('link', {
      name: /ver indicadores completos/i,
    });
    expect(fullLink).toHaveAttribute('href', '/lineas/1/indicadores');
  });

  it('muestra guiones (—) en divisiones entre cero y aviso discreto si falta configuración', async () => {
    vi.spyOn(configService, 'getConfig').mockResolvedValue(null);
    vi.spyOn(metricsService, 'getPresetRange').mockResolvedValue({
      preset: 'today',
      start: '2026-12-22T00:00:00.000Z',
      end: '2026-12-22T23:59:59.999Z',
    });
    vi.spyOn(metricsService, 'getMetrics').mockResolvedValue(
      buildMetrics({
        totalBottles: 0,
        goodBottles: 0,
        defectiveBottles: 0,
        qualityPercent: null,
        capacity: {
          bottlesPerMin: null,
          bottlesPerHour: null,
          nominalPercent: null,
        },
        waste: {
          defectiveCount: 0,
          defectivePercent: null,
          costMxn: null,
        },
        times: {
          avgPaceSeconds: null,
          maxPaceSeconds: null,
          avgAlertLatencySeconds: null,
          maxAlertLatencySeconds: null,
          avgOperatorReactionSeconds: null,
          unattendedAlertsCount: 0,
        },
        stops: {
          count: 0,
          totalSeconds: 0,
          longestSeconds: null,
          ongoingStop: null,
          items: [],
        },
        oee: {
          availabilityPercent: null,
          performancePercent: null,
          qualityPercent: null,
          overallPercent: null,
        },
        missingConfig: {
          nominalSpeed: true,
          costPerBottle: true,
          shifts: true,
          stopThreshold: true,
        },
      })
    );

    render(
      <MemoryRouter>
        <LineMetricsSummary lineId="2" />
      </MemoryRouter>
    );

    expect(await screen.findByLabelText('Calidad')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText(/falta configurar/i)).toBeInTheDocument();
    expect(screen.getByText(/turnos, velocidad nominal/i)).toBeInTheDocument();

    const cfgLink = screen.getByRole('link', { name: /ir a configuración/i });
    expect(cfgLink).toHaveAttribute('href', '/lineas/2/configuracion');
  });

  it('se actualiza en tiempo real al recibir eventos bottle_detected o alert_created', async () => {
    let bottleListener: ((bottle: BottleDetectionEvent) => void) | null = null;
    let alertListener: ((alert: Alert) => void) | null = null;

    vi.spyOn(configService, 'getConfig').mockResolvedValue(buildConfig());
    vi.spyOn(metricsService, 'getPresetRange').mockResolvedValue({
      preset: 'today',
      start: '2026-12-22T00:00:00.000Z',
      end: '2026-12-22T23:59:59.999Z',
    });

    const getMetricsSpy = vi
      .spyOn(metricsService, 'getMetrics')
      .mockResolvedValueOnce(buildMetrics({ totalBottles: 100, qualityPercent: 95.0 }))
      .mockResolvedValueOnce(
        buildMetrics({
          totalBottles: 101,
          goodBottles: 95,
          defectiveBottles: 6,
          qualityPercent: 94.1,
        })
      );

    vi.spyOn(systemService, 'subscribeBottleDetections').mockImplementation(
      (_lineId, cb) => {
        bottleListener = cb;
        return () => {
          bottleListener = null;
        };
      }
    );
    vi.spyOn(alertsService, 'subscribe').mockImplementation((_lineId, cb) => {
      alertListener = cb;
      return () => {
        alertListener = null;
      };
    });

    render(
      <MemoryRouter>
        <LineMetricsSummary lineId="1" />
      </MemoryRouter>
    );

    expect(await screen.findByText('95.0%')).toBeInTheDocument();
    expect(screen.getByText('100 bot · 5 def.')).toBeInTheDocument();

    // Disparar bottle_detected y alert_created seguidos (se agrupan por debounce)
    act(() => {
      bottleListener?.({
        id: 'bot-101',
        lineId: '1',
        timestamp: '2026-12-22T15:00:00.000Z',
        status: 'defectuosa',
        defectType: 'Sin tapa',
        score: 0.92,
      });
      alertListener?.({
        id: 'alt-101',
        lineId: '1',
        type: 'Sin tapa',
        bottleId: 'bot-101',
        detectedAt: '2026-12-22T15:00:00.000Z',
        alertedAt: '2026-12-22T15:00:01.000Z',
        operationTime: '00:10:00',
        timestamp: '15:00:00',
        status: 'nueva',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('94.1%')).toBeInTheDocument();
    });
    expect(screen.getByText('101 bot · 6 def.')).toBeInTheDocument();
    expect(getMetricsSpy).toHaveBeenCalledTimes(2);
  });
});

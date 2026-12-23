import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  alertsService,
  configService,
  linesService,
  metricsService,
  systemService,
} from '../services';
import type { BottleDetectionEvent, LineConfig, Metrics } from '../types';
import { Indicators } from './Indicators';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function buildMetrics(overrides: Partial<Metrics> = {}): Metrics {
  return {
    range: {
      preset: 'current_shift',
      start: '2026-12-22T07:00:00.000Z',
      end: '2026-12-22T15:00:00.000Z',
    },
    scheduledMinutes: 480,
    elapsedScheduledMinutes: 240,
    totalBottles: 200,
    goodBottles: 194,
    defectiveBottles: 6,
    capacity: {
      bottlesPerMin: 40.0,
      bottlesPerHour: 2400,
      nominalPercent: 80.0,
    },
    qualityPercent: 97.0,
    waste: {
      defectiveCount: 6,
      defectivePercent: 3.0,
      costMxn: 27.0,
    },
    times: {
      avgPaceSeconds: 1.5,
      maxPaceSeconds: 3.2,
      avgAlertLatencySeconds: 1.1,
      maxAlertLatencySeconds: 1.9,
      avgOperatorReactionSeconds: 8.5,
      unattendedAlertsCount: 0,
    },
    stops: {
      count: 1,
      totalSeconds: 45,
      longestSeconds: 45,
      ongoingStop: null,
      items: [
        {
          id: 'stop-1',
          lineId: '1',
          startedAt: '2026-12-22T10:00:00.000Z',
          endedAt: '2026-12-22T10:00:45.000Z',
          durationSeconds: 45,
          ongoing: false,
        },
      ],
    },
    oee: {
      availabilityPercent: 99.6,
      performancePercent: 80.0,
      qualityPercent: 97.0,
      overallPercent: 77.3,
    },
    charts: {
      productionByInterval: [{ label: '10:00', bottles: 200, nominalTarget: 50 }],
      qualityOverTime: [{ label: '10:00', qualityPercent: 97.0 }],
      defectsByType: [{ type: 'Sin tapa', count: 6 }],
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

const LINE_CONFIG: LineConfig = {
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
};

describe('Indicators (refresco automático en tiempo real)', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeAll(() => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('refresca KPIs y tabla de paros automáticamente al recibir bottle_detected sin volver a loading', async () => {
    let bottleListener: ((bottle: BottleDetectionEvent) => void) | null = null;

    vi.spyOn(linesService, 'getLine').mockResolvedValue({
      id: '1',
      name: 'Línea 1 - Botellas',
      product: 'Botella PET',
      status: 'activa',
      isActive: true,
    });
    vi.spyOn(configService, 'getConfig').mockResolvedValue(LINE_CONFIG);
    vi.spyOn(metricsService, 'getPresetRange').mockResolvedValue({
      preset: 'current_shift',
      start: '2026-12-22T07:00:00.000Z',
      end: '2026-12-22T15:00:00.000Z',
    });

    vi.spyOn(metricsService, 'getMetrics')
      .mockResolvedValueOnce(buildMetrics())
      .mockResolvedValueOnce(
        buildMetrics({
          totalBottles: 201,
          goodBottles: 194,
          defectiveBottles: 7,
          qualityPercent: 96.52,
          waste: {
            defectiveCount: 7,
            defectivePercent: 3.48,
            costMxn: 31.5,
          },
          stops: {
            count: 2,
            totalSeconds: 105,
            longestSeconds: 60,
            ongoingStop: {
              id: 'stop-2',
              lineId: '1',
              startedAt: '2026-12-22T11:00:00.000Z',
              durationSeconds: 60,
              ongoing: true,
            },
            items: [
              {
                id: 'stop-1',
                lineId: '1',
                startedAt: '2026-12-22T10:00:00.000Z',
                endedAt: '2026-12-22T10:00:45.000Z',
                durationSeconds: 45,
                ongoing: false,
              },
              {
                id: 'stop-2',
                lineId: '1',
                startedAt: '2026-12-22T11:00:00.000Z',
                durationSeconds: 60,
                ongoing: true,
              },
            ],
          },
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
    vi.spyOn(alertsService, 'subscribe').mockImplementation(() => () => {});

    render(
      <MemoryRouter initialEntries={['/lineas/1/indicadores']}>
        <Routes>
          <Route path="/lineas/:id/indicadores" element={<Indicators />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('97.00%')).toBeInTheDocument();
    expect(screen.getByText('194 correctas de 200 totales')).toBeInTheDocument();

    act(() => {
      bottleListener?.({
        id: 'bot-201',
        lineId: '1',
        timestamp: '2026-12-22T11:00:00.000Z',
        status: 'defectuosa',
        defectType: 'Sin tapa',
        score: 0.91,
      });
    });

    await waitFor(() => {
      expect(screen.getByText('96.52%')).toBeInTheDocument();
    });
    expect(screen.getByText('194 correctas de 201 totales')).toBeInTheDocument();
    expect(screen.getByText('En curso')).toBeInTheDocument();
  });
});

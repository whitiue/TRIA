import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_USER } from '../mocks/data';
import { useAlertsStore } from '../store/useAlertsStore';
import { useAuthStore } from '../store/useAuthStore';
import { LineDetail } from './LineDetail';

describe('LineDetail (alertas atendidas)', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: MOCK_USER });
    useAlertsStore.setState({
      alerts: [
        {
          id: 'alt-test-1',
          lineId: '1',
          type: 'Botella sin tapa',
          bottleId: 'bot-1',
          detectedAt: '2026-12-03T14:00:00.000Z',
          alertedAt: '2026-12-03T14:00:02.000Z',
          operationTime: '01:00:00',
          timestamp: '14:00:02',
          status: 'nueva',
        },
      ],
      loading: false,
      activeLineId: '1',
      latestAlertId: null,
    });
  });

  it('quita la alerta del panel cuando se marca como Atendida', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/lineas/1']}>
        <Routes>
          <Route path="/lineas/:id" element={<LineDetail />} />
        </Routes>
      </MemoryRouter>
    );

    const attendButtons = await screen.findAllByRole('button', {
      name: /atendida/i,
    });
    const firstAlertText = attendButtons[0]
      .closest('div')
      ?.parentElement?.querySelector('p')?.textContent;

    expect(firstAlertText).toBeTruthy();

    await user.click(attendButtons[0]);

    await waitFor(() => {
      const remainingButtons = screen.queryAllByRole('button', {
        name: /atendida/i,
      });
      const stillVisible = remainingButtons.some(
        (btn) =>
          btn.closest('div')?.parentElement?.querySelector('p')?.textContent ===
          firstAlertText
      );
      expect(stillVisible).toBe(false);
    });
  });
});

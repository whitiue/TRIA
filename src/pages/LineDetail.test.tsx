import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_USER } from '../mocks/data';
import { useAlertsStore } from '../store/useAlertsStore';
import { useAuthStore } from '../store/useAuthStore';
import { LineDetail } from './LineDetail';

describe('LineDetail (alertas, software toggle y Modo Dev)', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: MOCK_USER, initialized: true });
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

  it('oculta Modo Dev por defecto en Botellas y permite mostrarlo con el botón discreto', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/lineas/1']}>
        <Routes>
          <Route path="/lineas/:id" element={<LineDetail />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText(/dataset & fotos/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/calibración en vivo del umbral/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/resultados del modelo \(examen\)/i)
    ).not.toBeInTheDocument();

    const devBtn = await screen.findByRole('button', { name: /modo dev/i });
    await user.click(devBtn);

    expect(screen.getByText(/dataset & fotos/i)).toBeInTheDocument();
    expect(screen.getByText(/calibración en vivo del umbral/i)).toBeInTheDocument();
    expect(screen.getByText(/resultados del modelo \(examen\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /entrenar/i })).toBeInTheDocument();
    const evalBtn = screen.getByRole('button', { name: /examen/i });
    await user.click(evalBtn);
    expect(evalBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('no muestra el botón de Modo Dev en líneas 2 (Llantas) o 3 (Refrescos)', async () => {
    render(
      <MemoryRouter initialEntries={['/lineas/2']}>
        <Routes>
          <Route path="/lineas/:id" element={<LineDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await screen.findByRole('button', { name: /deshabilitado \/ apagado/i });
    expect(screen.queryByRole('button', { name: /modo dev/i })).not.toBeInTheDocument();
  });
});

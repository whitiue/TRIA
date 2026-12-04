import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_USER } from '../mocks/data';
import { useAlertsStore } from '../store/useAlertsStore';
import { useAuthStore } from '../store/useAuthStore';
import { Alerts } from './Alerts';

describe('Alerts (lista y detalle)', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: MOCK_USER });
    useAlertsStore.setState({
      alerts: [],
      loading: false,
      activeLineId: '1',
      latestAlertId: null,
    });
  });

  it('muestra la lista de alertas y permite abrir el detalle y marcar como atendida', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Alerts />
      </MemoryRouter>
    );

    const inspectButtons = await screen.findAllByRole('button', {
      name: /ver detalle de/i,
    });
    expect(inspectButtons.length).toBeGreaterThan(0);

    await user.click(inspectButtons[0]);

    expect(
      screen.getByRole('dialog', { name: /detalle de alerta/i })
    ).toBeInTheDocument();
    expect(screen.getByText('Captura de la botella')).toBeInTheDocument();
    expect(screen.getByText('Hora de detección')).toBeInTheDocument();
    expect(screen.getByText('Latencia de alerta')).toBeInTheDocument();

    const attendBtn = screen.getByRole('button', {
      name: /marcar como atendida/i,
    });
    await user.click(attendBtn);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^atendida$/i })).toBeDisabled();
    });
    expect(screen.getByText('Tiempo de reacción')).toBeInTheDocument();
  });
});

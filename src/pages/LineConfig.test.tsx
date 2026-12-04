import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_USER } from '../mocks/data';
import { useAuthStore } from '../store/useAuthStore';
import { LineConfigPage } from './LineConfig';

function renderLineConfig(lineId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/lineas/${lineId}/configuracion`]}>
      <Routes>
        <Route path="/lineas/:id/configuracion" element={<LineConfigPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('LineConfigPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAuthStore.setState({ user: MOCK_USER });
  });

  it('valida velocidad nominal, costo, umbral de paro y traslape de turnos', async () => {
    const user = userEvent.setup();
    renderLineConfig('1');

    const speedInput = await screen.findByLabelText(/velocidad nominal/i);
    const costInput = screen.getByLabelText(/costo por botella/i);
    const thresholdInput = screen.getByLabelText(/umbral de paro/i);

    await user.clear(speedInput);
    await user.type(speedInput, '0');
    await user.clear(costInput);
    await user.type(costInput, '-2');
    await user.clear(thresholdInput);
    await user.type(thresholdInput, '10.5');

    // Agregar un turno que se traslapa con el matutino (07:00-15:00)
    await user.click(screen.getByRole('button', { name: /agregar turno/i }));
    const startInputs = screen.getAllByLabelText('Inicio');
    await user.clear(startInputs[1]);
    await user.type(startInputs[1], '14:00');

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(
      screen.getByText('La velocidad nominal debe ser un número mayor a 0.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('El costo por botella debe ser un número mayor o igual a 0.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('El umbral de paro debe ser un entero mayor a 0 segundos.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Los horarios de los turnos no pueden traslaparse.')
    ).toBeInTheDocument();
  });

  it('guarda la configuración válida y muestra aviso "Cambios guardados"', async () => {
    const user = userEvent.setup();
    renderLineConfig('1');

    const speedInput = await screen.findByLabelText(/velocidad nominal/i);
    await user.clear(speedInput);
    await user.type(speedInput, '135');

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.getByText('Cambios guardados')).toBeInTheDocument();
    });
  });
});

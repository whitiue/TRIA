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
    useAuthStore.setState({ user: MOCK_USER, initialized: true });
  });

  it('muestra selector visual de Red de Cámara (AP Directo vs Router)', async () => {
    const user = userEvent.setup();
    renderLineConfig('1');

    const routerBtn = await screen.findByRole('button', {
      name: /red local \/ router/i,
    });
    await user.click(routerBtn);

    const ipInput = screen.getByLabelText(/ip de la cámara/i);
    await user.type(ipInput, '192.168.1.50');
    await user.click(screen.getByRole('button', { name: /guardar red de cámara/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/conexión de cámara guardada correctamente/i)
      ).toBeInTheDocument();
    });
  });

  it('permite detectar cámara y abrir el asistente Wi-Fi de 3 clics en modo Router', async () => {
    const user = userEvent.setup();
    renderLineConfig('1');

    const routerBtn = await screen.findByRole('button', {
      name: /red local \/ router/i,
    });
    await user.click(routerBtn);

    await user.click(
      screen.getByRole('button', { name: /detectar cámara automáticamente/i })
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/ip de la cámara/i)).toHaveValue('192.168.1.50');
    });

    await user.click(
      screen.getByRole('button', { name: /configurar wi-fi de la cámara en 3 clics/i })
    );
    await user.click(
      screen.getByRole('button', { name: /buscar redes wi-fi cercanas/i })
    );
    await waitFor(() => {
      expect(screen.getByText(/se encontraron 2 redes 2\.4 ghz/i)).toBeInTheDocument();
    });
  });

  it('valida velocidad nominal, costo, umbral de paro y traslape de turnos', async () => {
    const user = userEvent.setup();
    renderLineConfig('1');

    const generalTab = await screen.findByRole('button', { name: /general y turnos/i });
    await user.click(generalTab);

    const speedInput = await screen.findByLabelText(/velocidad nominal/i);
    const costInput = screen.getByLabelText(/costo por botella/i);
    const thresholdInput = screen.getByLabelText(/umbral de paro/i);

    await user.clear(speedInput);
    await user.type(speedInput, '0');
    await user.clear(costInput);
    await user.type(costInput, '-2');
    await user.clear(thresholdInput);
    await user.type(thresholdInput, '10.5');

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

    const generalTab = await screen.findByRole('button', { name: /general y turnos/i });
    await user.click(generalTab);

    const speedInput = await screen.findByLabelText(/velocidad nominal/i);
    await user.clear(speedInput);
    await user.type(speedInput, '135');

    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.getByText('Cambios guardados')).toBeInTheDocument();
    });
  });

  it('permite personalizar métricas visibles en la pestaña Personalización', async () => {
    const user = userEvent.setup();
    renderLineConfig('1');

    const metricsTab = await screen.findByRole('button', { name: /personalización/i });
    await user.click(metricsTab);

    expect(screen.getByText(/oee general y desglose/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /guardar métricas/i }));

    await waitFor(() => {
      expect(screen.getByText('Preferencias guardadas')).toBeInTheDocument();
    });
  });

  it('permite bloquear/desbloquear Modo Dev con PIN opcional y ver controles de carpeta models/', async () => {
    const user = userEvent.setup();
    renderLineConfig('1');

    const devTab = await screen.findByRole('button', { name: /modo dev y modelo/i });
    await user.click(devTab);

    expect(await screen.findByText(/control de modo dev/i)).toBeInTheDocument();
    expect(screen.getByText(/cargar carpeta de modelo/i)).toBeInTheDocument();

    // Guardar PIN y bloquear
    await user.type(screen.getByLabelText(/nuevo pin de modo dev/i), '4321');
    await user.click(screen.getByRole('button', { name: /guardar pin/i }));
    expect(await screen.findByText(/pin configurado/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /bloquear modo dev/i }));
    expect(await screen.findByText('Bloqueado')).toBeInTheDocument();

    // Desbloquear con PIN correcto
    await user.type(screen.getByLabelText(/pin actual de modo dev/i), '4321');
    await user.click(screen.getByRole('button', { name: /desbloquear modo dev/i }));
    expect(await screen.findByText('Habilitado')).toBeInTheDocument();
  });
});

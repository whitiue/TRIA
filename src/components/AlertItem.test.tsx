import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Alert } from '../types';
import { AlertItem } from './AlertItem';

const sampleAlert: Alert = {
  id: 'alt-1',
  lineId: '1',
  type: 'Botella sin tapa',
  bottleId: 'bot-1',
  detectedAt: '2026-12-03T14:32:00.000Z',
  alertedAt: '2026-12-03T14:32:02.000Z',
  operationTime: '02:32:01',
  timestamp: '14:32:02',
  status: 'nueva',
};

describe('AlertItem', () => {
  it('muestra el tipo de defecto, tiempo de operación y estado', () => {
    render(<AlertItem alert={sampleAlert} />);

    expect(screen.getByText(/Botella sin tapa:/i)).toBeInTheDocument();
    expect(screen.getByText('02:32:01')).toBeInTheDocument();
    expect(screen.getByText('Nueva')).toBeInTheDocument();
  });

  it('muestra el estado Atendida cuando la alerta ya fue atendida', () => {
    render(<AlertItem alert={{ ...sampleAlert, status: 'atendida' }} />);
    expect(screen.getByText('Atendida')).toBeInTheDocument();
  });

  it('ejecuta onInspect al hacer clic en el botón chevron', async () => {
    const user = userEvent.setup();
    const onInspect = vi.fn();

    render(<AlertItem alert={sampleAlert} showChevron onInspect={onInspect} />);

    await user.click(
      screen.getByRole('button', { name: /ver detalle de botella sin tapa/i })
    );
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(onInspect).toHaveBeenCalledWith(sampleAlert);
  });

  it('permite marcar directamente como Atendida desde el botón rápido', async () => {
    const user = userEvent.setup();
    const onMarkAttended = vi.fn();

    render(<AlertItem alert={sampleAlert} onMarkAttended={onMarkAttended} />);

    await user.click(screen.getByRole('button', { name: /atendida/i }));
    expect(onMarkAttended).toHaveBeenCalledWith('alt-1');
  });
});

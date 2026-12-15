import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { VideoPlayer } from './VideoPlayer';

describe('VideoPlayer', () => {
  it('muestra botones de probar alerta, parar sonido y simular error', async () => {
    const user = userEvent.setup();
    const onPlayAlertSound = vi.fn();
    const onStopAlertSound = vi.fn();
    const onSimulateError = vi.fn();

    render(
      <VideoPlayer
        streamUrl="mock://linea-botellas"
        isSoundPlaying
        onPlayAlertSound={onPlayAlertSound}
        onStopAlertSound={onStopAlertSound}
        onSimulateError={onSimulateError}
      />
    );

    await user.click(screen.getByRole('button', { name: /probar alerta/i }));
    await user.click(screen.getByRole('button', { name: /parar sonido/i }));
    await user.click(screen.getByRole('button', { name: /simular error/i }));

    expect(onPlayAlertSound).toHaveBeenCalledTimes(1);
    expect(onStopAlertSound).toHaveBeenCalledTimes(1);
    expect(onSimulateError).toHaveBeenCalledTimes(1);
  });

  it('renderiza stream MJPEG real y permite reintentar si falla', async () => {
    const user = userEvent.setup();

    render(<VideoPlayer streamUrl="http://192.168.4.1:81/stream" />);

    const img = screen.getByRole('img', {
      name: /stream en vivo de la cámara esp32-s3/i,
    });
    expect(img).toHaveAttribute('src', 'http://192.168.4.1:81/stream');

    fireEvent.error(img);
    expect(
      screen.getByText(/no se pudo conectar al stream de la cámara/i)
    ).toBeInTheDocument();
    expect(screen.getByText('SIN CONEXIÓN')).toBeInTheDocument();
    expect(screen.queryByText('REC')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /reintentar conexión/i }));
    expect(
      screen.getByRole('img', {
        name: /stream en vivo de la cámara esp32-s3/i,
      })
    ).toBeInTheDocument();
  });
});

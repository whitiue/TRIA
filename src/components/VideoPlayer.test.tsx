import { render, screen } from '@testing-library/react';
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
});

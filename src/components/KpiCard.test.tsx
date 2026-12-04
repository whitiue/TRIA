import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { KpiCard } from './KpiCard';

describe('KpiCard', () => {
  it('muestra valor principal y texto de apoyo cuando está configurado', () => {
    render(
      <MemoryRouter>
        <KpiCard
          title="Capacidad"
          value="118.4 bot/min"
          subtitle="7104 bot/h · 98.7% de la velocidad nominal"
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Capacidad')).toBeInTheDocument();
    expect(screen.getByText('118.4 bot/min')).toBeInTheDocument();
    expect(
      screen.getByText('7104 bot/h · 98.7% de la velocidad nominal')
    ).toBeInTheDocument();
  });

  it('muestra "Falta configurar" con enlace a configuración cuando falta un dato', () => {
    render(
      <MemoryRouter>
        <KpiCard
          title="Capacidad"
          value="—"
          missingLabel="velocidad nominal"
          configLink="/lineas/2/configuracion"
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Falta configurar velocidad nominal')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /ir a configuración/i });
    expect(link).toHaveAttribute('href', '/lineas/2/configuracion');
  });
});

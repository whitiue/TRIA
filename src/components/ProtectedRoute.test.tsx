import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_USER } from '../mocks/data';
import { useAuthStore } from '../store/useAuthStore';
import { ProtectedRoute } from './ProtectedRoute';

function renderProtected(initialRoute: string) {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <Routes>
        <Route path="/login" element={<div>Página Login</div>} />
        <Route element={<ProtectedRoute />}>
          <Route path="/lineas" element={<div>Página Líneas</div>} />
          <Route path="/lineas/:id" element={<div>Página Detalle</div>} />
          <Route path="/alertas" element={<div>Página Alertas</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('ProtectedRoute', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null });
  });

  it('redirige a /login si no hay sesión iniciada', () => {
    renderProtected('/lineas');
    expect(screen.getByText('Página Login')).toBeInTheDocument();
  });

  it('redirige /alertas a /login sin sesión', () => {
    renderProtected('/alertas');
    expect(screen.getByText('Página Login')).toBeInTheDocument();
  });

  it('permite acceder a las rutas protegidas cuando hay sesión', () => {
    useAuthStore.setState({ user: MOCK_USER });
    renderProtected('/lineas');
    expect(screen.getByText('Página Líneas')).toBeInTheDocument();
  });
});

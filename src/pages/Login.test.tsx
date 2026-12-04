import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_USER } from '../mocks/data';
import { useAuthStore } from '../store/useAuthStore';
import { Login } from './Login';

function renderLogin(initialPath = '/login') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/lineas" element={<div>Pantalla Líneas</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Login', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null });
  });

  it('muestra errores si los campos están vacíos', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole('button', { name: /iniciar sesión/i }));

    expect(screen.getByText('El correo es obligatorio')).toBeInTheDocument();
    expect(screen.getByText('El usuario es obligatorio')).toBeInTheDocument();
    expect(screen.getByText('La contraseña es obligatoria')).toBeInTheDocument();
  });

  it('valida el formato del correo electrónico', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText(/correo/i), 'correo-invalido');
    await user.type(screen.getByLabelText(/usuario/i), 'jperez');
    await user.type(screen.getByLabelText('Contraseña'), 'secreto123');
    await user.click(screen.getByRole('button', { name: /iniciar sesión/i }));

    expect(
      screen.getByText('Ingresa un correo electrónico válido')
    ).toBeInTheDocument();
  });

  it('permite mostrar y ocultar la contraseña', async () => {
    const user = userEvent.setup();
    renderLogin();

    const passwordInput = screen.getByLabelText('Contraseña');
    expect(passwordInput).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: /mostrar contraseña/i }));
    expect(passwordInput).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('button', { name: /ocultar contraseña/i }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('inicia sesión con datos válidos y redirige a /lineas', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText(/correo/i), 'juan.perez@tria.mx');
    await user.type(screen.getByLabelText(/usuario/i), 'jperez');
    await user.type(screen.getByLabelText('Contraseña'), '123456');
    await user.click(screen.getByRole('button', { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(screen.getByText('Pantalla Líneas')).toBeInTheDocument();
    });

    const storedUser = useAuthStore.getState().user;
    expect(storedUser?.name).toBe(MOCK_USER.name);
    expect(storedUser).not.toHaveProperty('password');
  });
});

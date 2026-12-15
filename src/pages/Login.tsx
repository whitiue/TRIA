import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { Panel } from '../components/Panel';
import { RobotIcon } from '../components/RobotIcon';
import { useAuthStore } from '../store/useAuthStore';

interface FormErrors {
  email?: string;
  password?: string;
  submit?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function Login() {
  const user = useAuthStore((s) => s.user);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/lineas" replace />;
  }

  const validate = (): FormErrors => {
    const nextErrors: FormErrors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      nextErrors.email = 'El correo es obligatorio';
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.email = 'Ingresa un correo electrónico válido';
    }

    if (!password.trim()) {
      nextErrors.password = 'La contraseña es obligatoria';
    }

    return nextErrors;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validationErrors = validate();
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/lineas', { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo iniciar sesión.';
      setErrors({ submit: message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
      <div className="mb-7 flex flex-col items-center gap-2.5">
        <Logo size="lg" />
        <p className="text-xs font-medium text-tria-muted">
          Monitoreo de líneas de producción
        </p>
      </div>

      <Panel variant="login" className="w-full max-w-md px-7 py-8 sm:px-9">
        <div className="flex flex-col items-center text-center mb-7">
          <RobotIcon size="lg" className="mb-4" />
          <h1 className="text-2xl font-bold text-tria-text tracking-tight">
            Inicio de sesión
          </h1>
          <p className="text-xs text-tria-muted mt-1">
            Acceso local al sistema de inspección y alertas
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <label
              htmlFor="email"
              className="block text-[11px] font-semibold uppercase tracking-wider text-tria-muted mb-1.5"
            >
              Correo
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-tria-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email || errors.submit) {
                    setErrors((prev) => ({
                      ...prev,
                      email: undefined,
                      submit: undefined,
                    }));
                  }
                }}
                placeholder="nombre@empresa.com"
                className="w-full rounded-lg bg-tria-bg border border-tria-border-strong focus:border-tria-logo-blue focus:ring-2 focus:ring-tria-logo-blue/25 py-2.5 pl-10 pr-4 text-sm text-tria-text placeholder:text-tria-muted/60 focus:outline-none transition-colors"
              />
            </div>
            {errors.email && (
              <p className="text-[#FF7B72] text-xs mt-1.5" role="alert">
                {errors.email}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-[11px] font-semibold uppercase tracking-wider text-tria-muted mb-1.5"
            >
              Contraseña
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-tria-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password || errors.submit) {
                    setErrors((prev) => ({
                      ...prev,
                      password: undefined,
                      submit: undefined,
                    }));
                  }
                }}
                placeholder="••••••••"
                className="w-full rounded-lg bg-tria-bg border border-tria-border-strong focus:border-tria-logo-blue focus:ring-2 focus:ring-tria-logo-blue/25 py-2.5 pl-10 pr-11 text-sm text-tria-text placeholder:text-tria-muted/60 focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-tria-muted hover:text-tria-text transition-colors"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            {errors.password && (
              <p className="text-[#FF7B72] text-xs mt-1.5" role="alert">
                {errors.password}
              </p>
            )}
          </div>

          {errors.submit && (
            <div
              role="alert"
              className="rounded-lg bg-tria-rec/10 border border-tria-rec/40 px-3.5 py-2.5 text-xs text-[#FF7B72] text-center"
            >
              {errors.submit}
            </div>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-tria-action/20 hover:bg-tria-action border border-tria-logo-blue/70 hover:border-tria-action disabled:opacity-60 px-6 py-2.5 text-sm font-semibold text-tria-logo-blue hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
            >
              {submitting ? 'Ingresando...' : 'Iniciar sesión'}
            </button>
          </div>
        </form>
      </Panel>
    </main>
  );
}

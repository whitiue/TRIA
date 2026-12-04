import { Eye, EyeOff } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { Panel } from '../components/Panel';
import { RobotIcon } from '../components/RobotIcon';
import { useAuthStore } from '../store/useAuthStore';

interface FormErrors {
  email?: string;
  username?: string;
  password?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function Login() {
  const user = useAuthStore((s) => s.user);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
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
    const trimmedUser = username.trim();

    if (!trimmedEmail) {
      nextErrors.email = 'El correo es obligatorio';
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.email = 'Ingresa un correo electrónico válido';
    }

    if (!trimmedUser) {
      nextErrors.username = 'El usuario es obligatorio';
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
      await login(email.trim(), username.trim(), password);
      navigate('/lineas', { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-tria-bg flex flex-col items-center justify-center px-4 py-10">
      <div className="mb-8">
        <Logo size="lg" />
      </div>

      <Panel variant="login" className="w-full max-w-md px-8 py-9 sm:px-10">
        <div className="flex flex-col items-center text-center mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-white mb-5">
            Inicio de sesión
          </h1>
          <RobotIcon size="lg" />
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5"
            >
              Correo
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
              }}
              placeholder="nombre@empresa.com"
              className="w-full bg-transparent border-b-2 border-white/40 focus:border-tria-action py-2 text-white placeholder:text-white/35 focus:outline-none transition-colors"
            />
            {errors.email && (
              <p className="text-red-400 text-xs mt-1.5" role="alert">
                {errors.email}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="username"
              className="block text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5"
            >
              Usuario
            </label>
            <input
              id="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (errors.username) {
                  setErrors((prev) => ({ ...prev, username: undefined }));
                }
              }}
              placeholder="Ingresa tu usuario"
              className="w-full bg-transparent border-b-2 border-white/40 focus:border-tria-action py-2 text-white placeholder:text-white/35 focus:outline-none transition-colors"
            />
            {errors.username && (
              <p className="text-red-400 text-xs mt-1.5" role="alert">
                {errors.username}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold uppercase tracking-wider text-white/75 mb-1.5"
            >
              Contraseña
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) {
                    setErrors((prev) => ({ ...prev, password: undefined }));
                  }
                }}
                placeholder="••••••••"
                className="w-full bg-transparent border-b-2 border-white/40 focus:border-tria-action py-2 pr-10 text-white placeholder:text-white/35 focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 text-white/70 hover:text-white transition-colors"
              >
                {showPassword ? (
                  <EyeOff className="w-5 h-5" />
                ) : (
                  <Eye className="w-5 h-5" />
                )}
              </button>
            </div>
            {errors.password && (
              <p className="text-red-400 text-xs mt-1.5" role="alert">
                {errors.password}
              </p>
            )}
          </div>

          <div className="pt-3 flex justify-center">
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto min-w-[210px] rounded-full bg-tria-pill hover:bg-tria-pill-hover disabled:opacity-60 px-8 py-3 text-sm sm:text-base font-bold text-white shadow-lg transition-colors focus:outline-none focus:ring-2 focus:ring-white/50"
            >
              {submitting ? 'Ingresando...' : 'Iniciar sesión'}
            </button>
          </div>
        </form>
      </Panel>
    </main>
  );
}

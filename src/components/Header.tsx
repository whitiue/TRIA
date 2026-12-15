import { Bell, Layers, LogOut } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAlertsStore } from '../store/useAlertsStore';
import { useAuthStore } from '../store/useAuthStore';
import { Logo } from './Logo';

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function Header() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const alerts = useAlertsStore((s) => s.alerts);
  const navigate = useNavigate();
  const location = useLocation();

  const pendingCount = alerts.filter((a) => a.status === 'nueva').length;
  const isLinesRoute = location.pathname.startsWith('/lineas');
  const isAlertsRoute = location.pathname.startsWith('/alertas');

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-30 w-full bg-tria-panel border-b border-tria-border">
      <div className="px-4 sm:px-6 h-14 flex items-center">
        <div className="max-w-[1600px] w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Link
              to="/lineas"
              aria-label="Ir a mis líneas de producción"
              className="shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue rounded-md"
            >
              <Logo size="sm" />
            </Link>

            <nav
              aria-label="Navegación principal"
              className="hidden sm:flex items-center gap-1 border-l border-tria-border pl-4"
            >
              <Link
                to="/lineas"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue ${
                  isLinesRoute
                    ? 'bg-tria-elevated text-tria-text border border-tria-border-strong'
                    : 'text-tria-muted hover:text-tria-text hover:bg-tria-elevated/60 border border-transparent'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Líneas
              </Link>

              <Link
                to="/alertas"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue ${
                  isAlertsRoute
                    ? 'bg-tria-elevated text-tria-text border border-tria-border-strong'
                    : 'text-tria-muted hover:text-tria-text hover:bg-tria-elevated/60 border border-transparent'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Alertas</span>
                {pendingCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.5 rounded bg-tria-alert/15 text-tria-alert border border-tria-alert/35 text-[10px] font-bold tabular-nums leading-none">
                    {pendingCount}
                  </span>
                )}
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden md:inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-tria-bg border border-tria-border text-[11px] font-medium text-tria-muted">
              <span className="w-1.5 h-1.5 rounded-full bg-tria-arrow-bg" />
              <span>Sistema local</span>
            </div>

            {user && (
              <div className="flex items-center gap-2 rounded-lg bg-tria-bg border border-tria-border pl-2.5 pr-1 py-1">
                <div className="hidden sm:flex flex-col text-right leading-tight pr-1">
                  <span className="text-xs font-semibold text-tria-text truncate max-w-[160px]">
                    {user.name}
                  </span>
                  <span className="text-[10px] text-tria-muted">Operación</span>
                </div>
                <div
                  className="w-7 h-7 rounded-md bg-tria-elevated border border-tria-border-strong text-tria-logo-blue font-bold text-[11px] flex items-center justify-center shrink-0"
                  title={user.name}
                >
                  {getInitials(user.name)}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Cerrar sesión"
                  aria-label="Cerrar sesión"
                  className="p-1.5 rounded-md text-tria-muted hover:text-tria-text hover:bg-tria-elevated transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tria-logo-blue"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Barra móvil hairline siempre accesible entre Líneas y Alertas */}
      <nav
        aria-label="Navegación móvil"
        className="sm:hidden grid grid-cols-2 border-t border-tria-border divide-x divide-tria-border bg-tria-bg"
      >
        <Link
          to="/lineas"
          className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
            isLinesRoute
              ? 'bg-tria-elevated text-tria-logo-blue'
              : 'text-tria-muted hover:text-tria-text'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Líneas</span>
        </Link>

        <Link
          to="/alertas"
          className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
            isAlertsRoute
              ? 'bg-tria-elevated text-tria-logo-blue'
              : 'text-tria-muted hover:text-tria-text'
          }`}
        >
          <Bell className="w-3.5 h-3.5" />
          <span>Alertas</span>
          {pendingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-tria-alert/15 text-tria-alert border border-tria-alert/35 text-[10px] font-bold tabular-nums leading-none">
              {pendingCount}
            </span>
          )}
        </Link>
      </nav>
    </header>
  );
}

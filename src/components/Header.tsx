import { LogOut } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/useAuthStore';
import { Logo } from './Logo';
import { RobotIcon } from './RobotIcon';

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
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-30 w-full bg-tria-panel/95 backdrop-blur-md border-b border-white/15 px-4 sm:px-8 py-3 shadow-lg shadow-black/25">
      <div className="max-w-7xl mx-auto grid grid-cols-3 items-center gap-4">
        <div className="flex items-center gap-3 justify-start">
          <Link
            to="/lineas"
            aria-label="Ir a mis líneas de producción"
            className="transition-transform hover:scale-[1.02]"
          >
            <Logo size="sm" />
          </Link>
          <span className="hidden md:inline-block text-[10px] font-semibold uppercase tracking-[0.18em] text-sky-200/70 border-l border-white/15 pl-3">
            Inspección Visual
          </span>
        </div>

        <div className="flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <RobotIcon size="sm" />
            <span
              className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-tria-arrow-bg border-2 border-tria-panel"
              title="Sistema activo"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          {user && (
            <div className="flex items-center gap-2.5 rounded-full bg-white/5 border border-white/10 pl-3.5 pr-1.5 py-1">
              <div className="hidden sm:flex flex-col text-right leading-tight">
                <span className="text-xs font-semibold text-white truncate max-w-[160px]">
                  {user.name}
                </span>
                <span className="text-[10px] text-sky-200/70">Operación</span>
              </div>
              <div
                className="w-8 h-8 rounded-full bg-gradient-to-br from-tria-action to-tria-logo-blue text-white font-bold text-xs flex items-center justify-center ring-2 ring-white/25 shrink-0"
                title={user.name}
              >
                {getInitials(user.name)}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
                className="p-1.5 rounded-full text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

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
    <header className="w-full bg-tria-panel border-b border-white/10 px-4 sm:px-8 py-3 shadow-md">
      <div className="max-w-7xl mx-auto grid grid-cols-3 items-center gap-4">
        <div className="flex items-center justify-start">
          <Link to="/lineas" aria-label="Ir a mis líneas de producción">
            <Logo size="sm" />
          </Link>
        </div>

        <div className="flex items-center justify-center">
          <RobotIcon size="sm" />
        </div>

        <div className="flex items-center justify-end gap-3">
          {user && (
            <>
              <span className="hidden sm:inline text-sm font-medium text-white/95 truncate max-w-[180px]">
                {user.name}
              </span>
              <div
                className="w-9 h-9 rounded-full bg-tria-action text-white font-bold text-xs flex items-center justify-center border-2 border-white/30 shrink-0"
                title={user.name}
              >
                {getInitials(user.name)}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
                className="p-2 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

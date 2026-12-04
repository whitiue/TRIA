import logoTextoImg from '../assets/logo-texto.png';

interface LogoProps {
  size?: 'sm' | 'lg';
  className?: string;
}

/**
 * Componente reemplazable para el logotipo principal TRIA.
 * Usa el recurso gráfico oficial y puede sustituirse por un SVG inline en el futuro.
 */
export function Logo({ size = 'sm', className = '' }: LogoProps) {
  const sizeClasses =
    size === 'lg' ? 'h-12 px-5 py-2 rounded-2xl' : 'h-8 px-3 py-1 rounded-xl';

  return (
    <div
      className={`inline-flex items-center justify-center bg-white/95 shadow-sm ${sizeClasses} ${className}`}
    >
      <img
        src={logoTextoImg}
        alt="TRIA"
        className="h-full w-auto object-contain select-none"
        draggable={false}
      />
    </div>
  );
}

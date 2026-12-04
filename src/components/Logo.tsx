import logoTextoImg from '../assets/logo-texto.png';

interface LogoProps {
  size?: 'sm' | 'lg';
  className?: string;
}

/**
 * Componente reemplazable para el logotipo principal TRIA.
 * Usa el recurso gráfico oficial sobre un contenedor limpio de alto contraste.
 */
export function Logo({ size = 'sm', className = '' }: LogoProps) {
  const sizeClasses =
    size === 'lg'
      ? 'h-12 px-5 py-2 rounded-2xl shadow-lg shadow-black/25'
      : 'h-9 px-3.5 py-1.5 rounded-xl shadow-md shadow-black/20';

  return (
    <div
      className={`inline-flex items-center justify-center bg-white ring-1 ring-white/40 ${sizeClasses} ${className}`}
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

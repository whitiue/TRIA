import logoTextoImg from '../assets/logo-texto.png';

interface LogoProps {
  size?: 'sm' | 'lg';
  className?: string;
}

/**
 * Logotipo principal TRIA sobre placa limpia de alto contraste.
 */
export function Logo({ size = 'sm', className = '' }: LogoProps) {
  const sizeClasses =
    size === 'lg'
      ? 'h-12 px-5 py-2 rounded-lg border border-tria-border-strong'
      : 'h-8 px-3 py-1.5 rounded-md border border-tria-border-strong';

  return (
    <div
      className={`inline-flex items-center justify-center bg-[#DCE3EC] ${sizeClasses} ${className}`}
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

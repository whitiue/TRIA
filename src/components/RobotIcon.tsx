import robotLogoImg from '../assets/logo.png';

interface RobotIconProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: 'w-10 h-10 p-1.5',
  md: 'w-14 h-14 p-2',
  lg: 'w-16 h-16 p-2.5',
} as const;

/**
 * Ícono de robot con lente/cámara de TRIA.
 * Componente aislado y reemplazable por SVG cuando se requiera.
 */
export function RobotIcon({ size = 'md', className = '' }: RobotIconProps) {
  return (
    <div
      className={`inline-flex items-center justify-center rounded-full bg-white ring-2 ring-tria-logo-blue/45 shadow-md shadow-black/25 ${SIZE_MAP[size]} ${className}`}
    >
      <img
        src={robotLogoImg}
        alt="Robot de inspección TRIA"
        className="w-full h-full object-contain select-none"
        draggable={false}
      />
    </div>
  );
}

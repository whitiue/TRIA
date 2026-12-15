import robotLogoImg from '../assets/logo.png';

interface RobotIconProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: 'w-9 h-9 p-1.5',
  md: 'w-12 h-12 p-2',
  lg: 'w-14 h-14 p-2',
} as const;

/**
 * Ícono de robot con lente/cámara de TRIA.
 */
export function RobotIcon({ size = 'md', className = '' }: RobotIconProps) {
  return (
    <div
      className={`inline-flex items-center justify-center rounded-full bg-[#DCE3EC] border border-tria-border-strong ${SIZE_MAP[size]} ${className}`}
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

import { ArrowRight } from 'lucide-react';
import type { ProductionLine } from '../types';

interface LineCardProps {
  line: ProductionLine;
  onSelect: (id: string) => void;
}

export function LineCard({ line, onSelect }: LineCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(line.id)}
      className="w-full bg-tria-action hover:bg-tria-action-hover rounded-xl px-5 sm:px-7 py-4 flex items-center justify-between gap-4 text-left shadow-md transition-colors group focus:outline-none focus:ring-2 focus:ring-white/50"
    >
      <div>
        <p className="text-base sm:text-lg font-semibold text-white">{line.name}</p>
        <p className="text-xs sm:text-sm text-white/80 mt-0.5">
          Producto: {line.product}
        </p>
      </div>

      <span className="w-11 h-11 rounded-full bg-tria-arrow-bg group-hover:bg-tria-arrow-bg-hover flex items-center justify-center shrink-0 shadow transition-transform group-hover:translate-x-0.5">
        <ArrowRight className="w-6 h-6 text-tria-arrow-icon stroke-[2.75]" />
      </span>
    </button>
  );
}

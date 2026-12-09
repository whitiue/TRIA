import { ArrowRight, Factory } from 'lucide-react';
import type { ProductionLine } from '../types';

interface LineCardProps {
  line: ProductionLine;
  onSelect: (id: string) => void;
}

export function LineCard({ line, onSelect }: LineCardProps) {
  const isActive = line.status === 'activa';

  return (
    <button
      type="button"
      onClick={() => onSelect(line.id)}
      className="w-full rounded-2xl bg-gradient-to-r from-[#1A5FA8] via-[#2574C7] to-tria-action hover:from-[#206BB8] hover:to-[#3A94EE] border border-white/20 px-5 sm:px-7 py-4.5 flex items-center justify-between gap-4 text-left shadow-lg shadow-black/20 hover:shadow-xl hover:-translate-y-0.5 transition-all group focus:outline-none focus:ring-2 focus:ring-white/60"
    >
      <div className="flex items-center gap-4 min-w-0">
        <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
          <Factory className="w-5 h-5 text-white" />
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-base sm:text-lg font-bold text-white truncate">
              {line.name}
            </p>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                isActive
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                  : 'bg-slate-900/35 text-white/75 border border-white/15'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isActive ? 'bg-emerald-400 animate-pulse' : 'bg-white/50'
                }`}
              />
              {isActive ? 'Cámara activa' : 'Deshabilitada'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-white/80 mt-0.5">
            Producto: {line.product}
          </p>
        </div>
      </div>

      <span className="w-11 h-11 rounded-full bg-tria-arrow-bg group-hover:bg-tria-arrow-bg-hover flex items-center justify-center shrink-0 shadow-md transition-transform group-hover:scale-105 group-hover:translate-x-0.5">
        <ArrowRight className="w-6 h-6 text-tria-arrow-icon stroke-[2.75]" />
      </span>
    </button>
  );
}

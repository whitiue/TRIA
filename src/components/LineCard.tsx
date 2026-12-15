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
      className={`w-full px-5 py-4 flex items-center justify-between gap-4 text-left transition-colors group focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tria-logo-blue ${
        isActive
          ? 'bg-tria-panel hover:bg-tria-elevated'
          : 'bg-tria-bg/50 hover:bg-tria-elevated/60 opacity-80 hover:opacity-100'
      }`}
    >
      <div className="flex items-center gap-4 min-w-0 flex-1">
        <div
          className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${
            isActive
              ? 'bg-tria-action/15 border-tria-action/45 text-tria-logo-blue'
              : 'bg-tria-bg border-tria-border text-tria-muted'
          }`}
        >
          <Factory className="w-4 h-4" />
        </div>

        <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-12 md:items-center gap-1 md:gap-4">
          <p className="md:col-span-5 text-sm sm:text-base font-bold text-tria-text leading-snug break-words">
            {line.name}
          </p>
          <p className="md:col-span-4 text-xs sm:text-sm text-tria-muted">
            Producto: <span className="text-tria-text/90">{line.product}</span>
          </p>
          <div className="md:col-span-3 md:flex md:justify-end">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                isActive
                  ? 'bg-tria-arrow-bg/10 text-[#56D364] border-tria-arrow-bg/35'
                  : 'bg-tria-bg text-tria-muted border-tria-border'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isActive ? 'bg-[#56D364]' : 'bg-tria-muted'
                }`}
              />
              {isActive ? 'Cámara activa' : 'Deshabilitada'}
            </span>
          </div>
        </div>
      </div>

      <span className="w-8 h-8 rounded-md bg-tria-bg group-hover:bg-tria-action/15 border border-tria-border-strong group-hover:border-tria-logo-blue/70 flex items-center justify-center shrink-0 text-tria-muted group-hover:text-tria-logo-blue transition-colors">
        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}

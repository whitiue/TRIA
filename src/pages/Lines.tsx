import { Layers } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Header } from '../components/Header';
import { LineCard } from '../components/LineCard';
import { Panel } from '../components/Panel';
import { linesService } from '../services';
import type { ProductionLine } from '../types';

export function Lines() {
  const [lines, setLines] = useState<ProductionLine[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    linesService
      .getLines()
      .then((data) => {
        if (active) setLines(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeCount = lines.filter((line) => line.status === 'activa').length;

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      {/* Banda de contexto superior de consola */}
      <div className="w-full bg-tria-panel border-b border-tria-border px-4 sm:px-6 py-4 tria-ruler-top">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-tria-action/15 border border-tria-logo-blue/50 text-tria-logo-blue flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-lg sm:text-2xl font-bold text-tria-text tracking-tight">
                Mis líneas de producción
              </h1>
              <p className="text-xs sm:text-sm text-tria-muted mt-0.5">
                Selecciona una línea para monitorear la cámara, alertas en vivo e
                indicadores.
              </p>
            </div>
          </div>

          {!loading && lines.length > 0 && (
            <div className="flex items-center gap-2 text-xs tabular-nums">
              <span className="px-2.5 py-1 rounded-md bg-tria-bg border border-tria-border text-tria-muted">
                Total: <strong className="text-tria-text">{lines.length}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-md bg-tria-arrow-bg/10 border border-tria-arrow-bg/35 text-[#56D364]">
                Activas: <strong>{activeCount}</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      <main className="flex-1 px-4 sm:px-6 py-6">
        <Panel className="max-w-[1600px] mx-auto overflow-hidden">
          <div className="hidden md:grid grid-cols-12 gap-4 px-5 py-2.5 bg-tria-bg/70 border-b border-tria-border text-[11px] font-semibold uppercase tracking-wider text-tria-muted">
            <span className="col-span-5 pl-12">Línea</span>
            <span className="col-span-4">Producto</span>
            <span className="col-span-3 text-right pr-12">Estado de cámara</span>
          </div>

          {loading ? (
            <div className="divide-y divide-tria-border">
              {[1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-20 bg-tria-panel animate-pulse px-5 py-4"
                />
              ))}
            </div>
          ) : lines.length === 0 ? (
            <p className="text-center text-tria-muted py-12 text-sm">
              Aún no tienes líneas de producción
            </p>
          ) : (
            <div className="divide-y divide-tria-border">
              {lines.map((line) => (
                <LineCard
                  key={line.id}
                  line={line}
                  onSelect={(id) => navigate(`/lineas/${id}`)}
                />
              ))}
            </div>
          )}
        </Panel>
      </main>
    </div>
  );
}

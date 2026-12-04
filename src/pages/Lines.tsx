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

  return (
    <div className="min-h-screen bg-tria-bg flex flex-col">
      <Header />

      <main className="flex-1 px-4 sm:px-8 py-10">
        <Panel className="max-w-3xl mx-auto px-6 py-8 sm:px-10 sm:py-10">
          <h1 className="text-2xl sm:text-3xl font-bold text-white text-center mb-8">
            Mis líneas de producción
          </h1>

          {loading ? (
            <p className="text-center text-white/70 py-8">Cargando líneas...</p>
          ) : lines.length === 0 ? (
            <p className="text-center text-white/75 py-10 text-base sm:text-lg">
              Aún no tienes líneas de producción
            </p>
          ) : (
            <div className="space-y-4">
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

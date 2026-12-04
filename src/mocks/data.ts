import type { ProductionLine, User } from '../types';

export const MOCK_USER: User = {
  id: 'usr-001',
  name: 'Jasd',
  email: 'juan.perez@tria.mx',
};

export const MOCK_LINES: ProductionLine[] = [
  {
    id: '1',
    name: 'Empresa de botellas de plástico',
    product: 'Botellas de plástico',
    status: 'activa',
  },
  {
    id: '2',
    name: 'Empresa de creación de ruedas',
    product: 'Ruedas',
    status: 'inactiva',
  },
  {
    id: '3',
    name: 'Empresa de creación de refrescos',
    product: 'Refrescos',
    status: 'activa',
  },
];

export const MOCK_DEFECT_TYPES: readonly string[] = [
  'Botella sin tapa',
  'Sello mal colocado',
  'Boca dañada',
  'Botella deformada',
];

export const INITIAL_OPERATION_SECONDS = 2 * 3600 + 31 * 60 + 42; // 02:31:42

export function formatOperationTime(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

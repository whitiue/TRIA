import type { ReactNode } from 'react';

interface PanelProps {
  children: ReactNode;
  className?: string;
  variant?: 'default' | 'login';
}

export function Panel({ children, className = '', variant = 'default' }: PanelProps) {
  const bgClass = variant === 'login' ? 'bg-tria-panel-login' : 'bg-tria-panel';

  return (
    <section className={`${bgClass} rounded-lg border border-tria-border ${className}`}>
      {children}
    </section>
  );
}

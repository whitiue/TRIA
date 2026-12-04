import type { ReactNode } from 'react';

interface PanelProps {
  children: ReactNode;
  className?: string;
  variant?: 'default' | 'login';
}

export function Panel({ children, className = '', variant = 'default' }: PanelProps) {
  const bgClass = variant === 'login' ? 'bg-tria-panel-login/95' : 'bg-tria-panel/95';

  return (
    <section
      className={`${bgClass} backdrop-blur-md rounded-2xl shadow-2xl shadow-black/35 border border-white/15 ring-1 ring-inset ring-white/5 ${className}`}
    >
      {children}
    </section>
  );
}

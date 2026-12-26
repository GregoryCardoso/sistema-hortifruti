import type { ReactNode } from 'react';
import Area from '@/components/Area';

export default function LayoutDeDentro({ children }: { children: ReactNode }) {
  return <Area>{children}</Area>;
}

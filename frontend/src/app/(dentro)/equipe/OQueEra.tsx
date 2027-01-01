import type { ReactNode } from 'react';
import styles from './OQueEra.module.css';

// No topo de Corrigir: o que está gravado, para comparar com o que a pessoa muda.
export default function OQueEra({ texto, children }: { texto: string; children?: ReactNode }) {
  return (
    <div className={styles.era}>
      <p>{`Era: ${texto}`}</p>
      {children}
      <p>O dia e a hora continuam os mesmos.</p>
    </div>
  );
}

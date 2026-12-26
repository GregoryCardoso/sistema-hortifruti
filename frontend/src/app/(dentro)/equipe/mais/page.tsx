import { ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { MAIS, TELAS } from '@/lib/telas';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Mais' };

export default function PaginaMais() {
  return (
    <ul className={styles.lista}>
      {TELAS.filter((tela) => tela.dentroDe === MAIS).map(({ caminho, titulo }) => (
        <li key={caminho}>
          <Link href={caminho} prefetch={false} className={styles.link}>
            {titulo}
            <ChevronRight aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

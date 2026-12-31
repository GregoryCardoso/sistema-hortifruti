import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { reais } from '@/lib/dinheiro';
import styles from './Financeiro.module.css';

// A linha inteira abre a tela. O valor fica à direita, ou embaixo com letra ampliada.
export default function LinkComValor({ href, nome, centavos }: { href: string; nome: string; centavos?: number }) {
  return (
    <Link href={href} prefetch={false} className={styles.link}>
      <span>
        <span>{nome}</span> {centavos !== undefined && <span>{reais(centavos)}</span>}
      </span>
      <ChevronRight aria-hidden="true" />
    </Link>
  );
}

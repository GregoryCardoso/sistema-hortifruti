import Link from 'next/link';
import type { ReactNode } from 'react';
import Foto from '@/components/Foto';
import styles from './Cartao.module.css';

export function Cartoes({ children }: { children: ReactNode }) {
  return <ul className={styles.lista}>{children}</ul>;
}

type Props = {
  href: string;
  titulo: string;
  detalhes?: (string | null)[];
  etiquetas?: string[];
  // `null` mostra o desenho no lugar. Sem `foto`, o cartão só tem texto.
  foto?: string | null;
  desativado?: boolean;
};

// Item de lista que abre outra tela. Usar dentro de Cartoes.
export default function Cartao({ href, titulo, detalhes = [], etiquetas = [], foto, desativado = false }: Props) {
  return (
    <li>
      <Link href={href} prefetch={false} className={`${styles.cartao} ${desativado ? styles.desativado : ''}`}>
        {foto !== undefined && <Foto url={foto} />}
        <span className={styles.textos}>
          <span className={styles.titulo}>{titulo}</span>
          {detalhes.map((texto) => texto && <span key={texto} className={styles.detalhe}>{texto}</span>)}
          {etiquetas.map((texto) => <span key={texto} className={styles.etiqueta}>{texto}</span>)}
        </span>
      </Link>
    </li>
  );
}

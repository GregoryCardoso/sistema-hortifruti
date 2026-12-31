import Link from 'next/link';
import type { ReactNode } from 'react';
import Foto from '@/components/Foto';
import styles from './Cartao.module.css';

export function Cartoes({ children }: { children: ReactNode }) {
  return <ul className={styles.lista}>{children}</ul>;
}

type Props = {
  // Sem ele, o cartão só mostra.
  href?: string;
  titulo: string;
  // O número que a tela existe para mostrar.
  destaque?: string;
  detalhes?: (string | null)[];
  etiquetas?: string[];
  // `null` mostra o desenho no lugar. Sem `foto`, o cartão só tem texto.
  foto?: string | null;
  desativado?: boolean;
  // O destaque não vale mais.
  riscado?: boolean;
  // Um botão ou link em uma linha só dele, embaixo do texto. Só no cartão sem `href`.
  acao?: ReactNode;
};

// Item de lista, que pode abrir outra tela. Usar dentro de Cartoes.
export default function Cartao({ href, titulo, destaque, detalhes = [], etiquetas = [], foto, desativado = false, riscado = false, acao }: Props) {
  const className = `${styles.cartao} ${desativado ? styles.desativado : ''}`;
  const conteudo = (
    <>
      {foto !== undefined && <Foto url={foto} />}
      <span className={styles.textos}>
        <span className={styles.titulo}>{titulo}</span>
        {destaque && <span className={styles.destaque}>{riscado ? <s>{destaque}</s> : destaque}</span>}
        {detalhes.map((texto) => texto && <span key={texto} className={styles.detalhe}>{texto}</span>)}
        {etiquetas.map((texto) => <span key={texto} className={styles.etiqueta}>{texto}</span>)}
      </span>
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} prefetch={false} className={className}>
          {conteudo}
        </Link>
      ) : (
        <div className={className}>
          {conteudo}
          {acao}
        </div>
      )}
    </li>
  );
}

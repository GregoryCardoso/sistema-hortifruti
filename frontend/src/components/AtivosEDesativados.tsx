import type { ReactNode } from 'react';
import styles from './AtivosEDesativados.module.css';

type Props<T> = {
  itens: T[];
  // "Desativados" ou "Desativadas".
  titulo: string;
  // `h3` quando a lista já está dentro de uma seção.
  Titulo?: 'h2' | 'h3';
  children: (grupo: T[]) => ReactNode;
};

// Os ativos primeiro e, no fim, os desativados com título próprio. Grupo vazio não aparece.
export default function AtivosEDesativados<T extends { ativo: boolean }>({ itens, titulo, Titulo = 'h2', children }: Props<T>) {
  const ativos = itens.filter((item) => item.ativo);
  const desativados = itens.filter((item) => !item.ativo);
  return (
    <>
      {ativos.length > 0 && children(ativos)}
      {desativados.length > 0 && (
        <>
          <Titulo className={styles.titulo}>{titulo}</Titulo>
          {children(desativados)}
        </>
      )}
    </>
  );
}

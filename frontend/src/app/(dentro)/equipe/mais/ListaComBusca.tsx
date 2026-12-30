'use client';

import { useState, type ReactNode } from 'react';
import AtivosEDesativados from '@/components/AtivosEDesativados';
import Campo from '@/components/ui/Campo';
import { combina, combinaTelefone } from '@/lib/busca';
import { useMemoria } from '@/lib/memoria';
import styles from './lista.module.css';

type Props<T> = {
  itens: T[];
  // 'cliente' ou 'fornecedor'.
  coisa: string;
  // Onde a busca fica guardada ao trocar de tela.
  memoria: string;
  children: (grupo: T[]) => ReactNode;
};

// Busca por nome ou telefone, com os desativados no fim.
export default function ListaComBusca<T extends { nome: string; telefone: string | null; ativo: boolean }>({ itens, coisa, memoria, children }: Props<T>) {
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso o campo tem o próprio valor.
  const [guardada, guardar] = useMemoria(memoria, '');
  const [busca, setBusca] = useState(guardada);
  if (itens.length === 0) return <p className={styles.vazia}>{`Nenhum ${coisa} cadastrado.`}</p>;

  const achados = itens.filter(({ nome, telefone }) => combina(busca, nome, telefone) || combinaTelefone(busca, telefone ?? ''));
  return (
    <div className={styles.lista}>
      <Campo
        rotulo={`Buscar ${coisa}`}
        type="search"
        name="busca"
        autoComplete="off"
        enterKeyHint="search"
        value={busca}
        onChange={(event) => {
          setBusca(event.target.value);
          guardar(event.target.value);
        }}
      />
      {achados.length === 0 && <p className={styles.vazia}>{`Nenhum ${coisa} encontrado para “${busca.trim()}”.`}</p>}
      <AtivosEDesativados itens={achados} titulo="Desativados">
        {children}
      </AtivosEDesativados>
    </div>
  );
}

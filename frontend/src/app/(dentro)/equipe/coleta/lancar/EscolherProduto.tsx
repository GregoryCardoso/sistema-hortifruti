import { useState } from 'react';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import { combina } from '@/lib/busca';
import { nomeDoProduto } from '@/lib/coleta';
import type { ProdutoDaColeta } from '@/types/api';
import styles from '../Coleta.module.css';
import type { Escolhido } from './produto';

type Props = { produtos: ProdutoDaColeta[]; onEscolher: (produto: Escolhido) => void; onEscrever: (nome: string) => void };

// O catálogo inteiro, uma linha por unidade. O que não está nele é escrito à mão.
export default function EscolherProduto({ produtos, onEscolher, onEscrever }: Props) {
  const [busca, setBusca] = useState('');
  const achados = produtos.flatMap(({ nome, unidades }) =>
    unidades.map(({ nome: unidade, ...resto }): Escolhido => ({ nome, unidade, ...resto })).filter((produto) => combina(busca, nomeDoProduto(produto)))
  );
  const procurou = busca.trim() !== '';
  return (
    <div className={styles.secao}>
      <Campo rotulo="Buscar produto" type="search" name="busca" autoComplete="off" enterKeyHint="search" value={busca} onChange={(event) => setBusca(event.target.value)} />
      {achados.length === 0 && <p>{procurou ? `Nenhum produto encontrado para “${busca.trim()}”.` : 'Nenhum produto no catálogo.'}</p>}
      {achados.length > 0 && (
        <ul className={styles.produtos}>
          {achados.map((produto) => (
            <li key={'produtoUnidadeId' in produto ? produto.produtoUnidadeId : ''}>
              <button type="button" className={styles.escolha} onClick={() => onEscolher(produto)}>
                {nomeDoProduto(produto)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {(procurou || achados.length === 0) && (
        <>
          {achados.length > 0 && <p>Não é nenhum destes?</p>}
          <Button variant="secundaria" onClick={() => onEscrever(busca.trim())}>
            Escrever o nome
          </Button>
        </>
      )}
    </div>
  );
}

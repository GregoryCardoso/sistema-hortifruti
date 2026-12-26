'use client';

import Link from 'next/link';
import { useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import { combina } from '@/lib/busca';
import { useProdutos } from '@/lib/catalogo';
import { useMemoria } from '@/lib/memoria';
import { PRODUTOS } from '@/lib/telas';
import type { Produto, UnidadeDoProduto } from '@/types/api';
import styles from '../lista.module.css';

const descrever = ({ nome, conteudo }: UnidadeDoProduto) => (conteudo ? `${nome} (${conteudo})` : nome);

function Lista({ produtos }: { produtos: Produto[] }) {
  return (
    <Cartoes>
      {produtos.map(({ id, nome, categoria, fotoUrl, disponivel, ativo, unidades }) => (
        <Cartao
          key={id}
          href={`${PRODUTOS}editar/?id=${id}`}
          foto={fotoUrl}
          titulo={nome}
          detalhes={[categoria, unidades.map(descrever).join(', ')]}
          etiquetas={disponivel ? [] : ['Em falta']}
          desativado={!ativo}
        />
      ))}
    </Cartoes>
  );
}

function ProdutosComBusca({ produtos }: { produtos: Produto[] }) {
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso o campo tem o próprio valor.
  const [guardada, guardar] = useMemoria('busca-de-produtos', '');
  const [busca, setBusca] = useState(guardada);
  if (produtos.length === 0) return <p className={styles.vazia}>Nenhum produto cadastrado.</p>;

  const achados = produtos.filter(({ nome, categoria }) => combina(busca, nome, categoria));
  const ativos = achados.filter((produto) => produto.ativo);
  const desativados = achados.filter((produto) => !produto.ativo);
  return (
    <div className={styles.lista}>
      <Campo
        rotulo="Buscar produto"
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
      {achados.length === 0 && <p className={styles.vazia}>{`Nenhum produto encontrado para “${busca.trim()}”.`}</p>}
      {ativos.length > 0 && <Lista produtos={ativos} />}
      {desativados.length > 0 && (
        <>
          <h2 className={styles.secao}>Desativados</h2>
          <Lista produtos={desativados} />
        </>
      )}
    </div>
  );
}

export default function ListaDeProdutos() {
  const consulta = useProdutos();
  return (
    <>
      <Consulta consulta={consulta}>{(produtos) => <ProdutosComBusca produtos={produtos} />}</Consulta>
      <AcaoDaTela>
        <Link href={`${PRODUTOS}novo/`} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Novo produto
        </Link>
      </AcaoDaTela>
    </>
  );
}

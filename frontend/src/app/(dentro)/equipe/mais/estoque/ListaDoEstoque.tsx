'use client';

import Link from 'next/link';
import { useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import { combina } from '@/lib/busca';
import { nomeDoProduto } from '@/lib/coleta';
import { diaEHora } from '@/lib/datas';
import { useEstoque } from '@/lib/estoque';
import { useMemoria } from '@/lib/memoria';
import { mostrarQuantidade } from '@/lib/quantidade';
import { CONTAR_PRODUTO, telaDeContar } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { Estoque, LinhaDoEstoque } from '@/types/api';
import styles from './Estoque.module.css';

function Linha({ linha }: { linha: LinhaDoEstoque }) {
  const { tipo, galpao, aChegar, comAChegar, pedidos, faltam, contadoEm } = linha;
  const nome = nomeDoProduto(linha);
  return (
    <Cartao
      titulo={nome}
      detalhes={[
        `No galpão: ${mostrarQuantidade(galpao)}`,
        galpao < 0 ? 'Confira os lançamentos.' : null,
        `A chegar: ${mostrarQuantidade(aChegar)}`,
        `Com o que vai chegar: ${mostrarQuantidade(comAChegar)}`,
        `Pedidos: ${mostrarQuantidade(pedidos)}`,
        faltam > 0 ? `${faltam > 1 ? 'Faltam' : 'Falta'} ${mostrarQuantidade(faltam)}` : null,
        contadoEm && `Contado em ${diaEHora(contadoEm)}`,
      ]}
      etiquetas={[...(tipo === 'escrito' ? ['Só desta vez'] : []), ...(contadoEm === null ? ['Falta contar'] : [])]}
      acao={
        <Link href={telaDeContar(linha)} prefetch={false} aria-label={`Contar ${nome}`} className={`${botao.button} ${botao.secundaria}`}>
          Contar
        </Link>
      }
    />
  );
}

function Linhas({ estoque: { aguardando, linhas }, busca }: { estoque: Estoque; busca: string }) {
  // O que chega pode pôr outro "Contar" debaixo do dedo.
  const toque = useToqueNaLinhaCerta();
  const achadas = linhas.filter((linha) => combina(busca, nomeDoProduto(linha)));
  return (
    <div {...toque} className={styles.secao}>
      {aguardando > 0 && <p className={styles.aviso}>{aguardando === 1 ? '1 item aguardando não entra na conta.' : `${aguardando} itens aguardando não entram na conta.`}</p>}
      {achadas.length === 0 ? (
        <p>{`Nenhum produto encontrado para “${busca.trim()}”.`}</p>
      ) : (
        <Cartoes>
          {achadas.map((linha) => (
            <Linha key={`${linha.tipo} ${linha.id}`} linha={linha} />
          ))}
        </Cartoes>
      )}
    </div>
  );
}

function Ligado({ estoque }: { estoque: Estoque }) {
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso o campo tem o próprio valor.
  const [guardada, guardar] = useMemoria('busca-do-estoque', '');
  const [busca, setBusca] = useState(guardada);
  return (
    <div className={styles.tela}>
      <p>Venda na pedra só com o total não baixa o estoque.</p>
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
      {/* Outra busca é outra lista: quem moveu as linhas foi a própria pessoa. */}
      <Linhas key={busca} estoque={estoque} busca={busca} />
    </div>
  );
}

// A conta é do servidor. Antes da primeira contagem não há número: as saídas antigas não foram registradas.
export default function ListaDoEstoque() {
  return (
    <Consulta consulta={useEstoque()}>
      {(estoque) => (
        <>
          {estoque.ligado ? <Ligado estoque={estoque} /> : <p>Para começar, conte o que tem no galpão. Só o que acontecer depois da contagem entra na conta.</p>}
          <AcaoDaTela>
            <Link href={CONTAR_PRODUTO} prefetch={false} className={`${botao.button} ${botao.principal}`}>
              {estoque.ligado ? 'Contar outro produto' : 'Contar produto'}
            </Link>
          </AcaoDaTela>
        </>
      )}
    </Consulta>
  );
}

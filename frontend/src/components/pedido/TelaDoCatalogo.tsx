'use client';

import Link from 'next/link';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import AcaoDaTela from '@/components/AcaoDaTela';
import { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Foto from '@/components/Foto';
import Quantidade, { irParaQuantidadeErrada } from '@/components/Quantidade';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { combina } from '@/lib/busca';
import { BUSCA_DO_CATALOGO, textosDoCatalogo } from '@/lib/catalogo';
import { reais } from '@/lib/dinheiro';
import { useMemoria, useQuantidadesErradas, type QuantidadesErradas } from '@/lib/memoria';
import { quantosItens } from '@/lib/pedidos';
import { quantidadeErrada } from '@/lib/quantidade';
import { useRascunho } from '@/lib/rascunho';
import type { ProdutoDoCatalogo } from '@/types/api';
import type { Para, ResultadoDoCatalogo } from './para';
import styles from './TelaDoCatalogo.module.css';

const TODAS = '';

type Montagem = Pick<ReturnType<typeof useRascunho>, 'rascunho' | 'definirQuantidade'> & Pick<QuantidadesErradas, 'erradas' | 'marcarErrada'>;
type Filtro = ReturnType<typeof useFiltro>;

const quantidadeDe = ({ rascunho }: Pick<Montagem, 'rascunho'>, id: string) => rascunho?.itens.find((item) => item.produtoUnidadeId === id)?.quantidade;

function Produto({ produto: { nome, fotoUrl, disponivel, unidades }, montagem }: { produto: ProdutoDoCatalogo; montagem: Montagem }) {
  const { definirQuantidade, erradas, marcarErrada } = montagem;
  return (
    <li className={styles.cartao}>
      <div className={styles.topo}>
        <Foto url={fotoUrl} />
        <div className={styles.nome}>
          <h2 className={styles.titulo}>{nome}</h2>
          {!disponivel && <p className={styles.etiqueta}>Em falta</p>}
        </div>
      </div>
      {unidades.map(({ produtoUnidadeId, nome: unidade, conteudo, aceitaFracao, precoCentavos }) => (
        <div key={produtoUnidadeId} className={styles.unidade}>
          <p className={styles.nomeEPreco}>
            <span>{conteudo ? `${unidade} (${conteudo})` : unidade}</span>{' '}
            <span className={precoCentavos === null ? styles.semPreco : styles.preco}>
              {precoCentavos === null ? 'Preço a confirmar' : reais(precoCentavos)}
            </span>
          </p>
          {disponivel && (
            <Quantidade
              nome={`${nome}, ${unidade}`}
              aceitaFracao={aceitaFracao}
              valor={quantidadeDe(montagem, produtoUnidadeId)}
              onMudar={(quantidade) => definirQuantidade({ produtoUnidadeId, nome, unidade }, quantidade)}
              errado={erradas[produtoUnidadeId]}
              onErrado={(texto) => marcarErrada(produtoUnidadeId, texto)}
            />
          )}
        </div>
      ))}
    </li>
  );
}

// A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso o campo tem o próprio valor.
function useFiltro(nome: string) {
  const [guardado, guardar] = useMemoria(nome, '');
  const [valor, setValor] = useState(guardado);
  const mudar = (novo: string) => {
    setValor(novo);
    guardar(novo);
  };
  return [valor, mudar] as const;
}

const NaoEncontrei = ({ escrever }: { escrever: string }) => (
  <Link href={escrever} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
    Não encontrei o produto
  </Link>
);

type PropsDaBusca = { produtos: ProdutoDoCatalogo[]; montagem: Montagem; filtroDaBusca: Filtro; filtroDaCategoria: Filtro; escrever: string };

function CatalogoComBusca({ produtos, montagem, filtroDaBusca, filtroDaCategoria, escrever }: PropsDaBusca) {
  const [busca, setBusca] = filtroDaBusca;
  const [escolhida, setEscolhida] = filtroDaCategoria;
  if (produtos.length === 0) {
    return (
      <div className={styles.catalogo}>
        <p className={styles.vazia}>Nenhum produto no catálogo.</p>
        <NaoEncontrei escrever={escrever} />
      </div>
    );
  }

  const categorias = [...new Set(produtos.flatMap(({ categoria }) => categoria ?? []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  // A categoria escolhida pode sumir quando o catálogo se atualiza.
  const categoria = categorias.includes(escolhida) ? escolhida : TODAS;
  const achados = produtos.filter((p) => (categoria === TODAS || p.categoria === categoria) && combina(busca, p.nome, p.categoria));
  return (
    <div className={styles.catalogo}>
      <Campo
        rotulo="Buscar produto"
        type="search"
        name="busca"
        autoComplete="off"
        enterKeyHint="search"
        value={busca}
        onChange={(event) => setBusca(event.target.value)}
      />
      {categorias.length > 0 && (
        <Selecao rotulo="Categoria" name="categoria" value={categoria} onChange={(event) => setEscolhida(event.target.value)}>
          <option value={TODAS}>Todas</option>
          {categorias.map((nome) => (
            <option key={nome} value={nome}>
              {nome}
            </option>
          ))}
        </Selecao>
      )}
      {achados.length === 0 ? (
        <p className={styles.vazia}>{`Nenhum produto encontrado para “${busca.trim()}”.`}</p>
      ) : (
        <Cartoes>
          {achados.map((produto) => (
            <Produto key={produto.id} produto={produto} montagem={montagem} />
          ))}
        </Cartoes>
      )}
      <NaoEncontrei escrever={escrever} />
    </div>
  );
}

// `consulta` traz os produtos com os preços de quem vai receber.
export default function TelaDoCatalogo({ para: { usuarioId, chave, telas }, consulta }: { para: Para; consulta: ResultadoDoCatalogo }) {
  const montagem = { ...useRascunho(usuarioId, chave), ...useQuantidadesErradas(chave) };
  const filtroDaBusca = useFiltro(`${BUSCA_DO_CATALOGO}:${chave}`);
  const filtroDaCategoria = useFiltro(`categoria-do-catalogo:${chave}`);
  const { rascunho, erradas } = montagem;

  // Só conta o que tem campo para corrigir: produto que ficou em falta ou saiu não pode prender o pedido.
  const haErrada = () =>
    (consulta.data ?? []).some(
      ({ disponivel, unidades }) =>
        disponivel &&
        unidades.some(({ produtoUnidadeId: id, aceitaFracao }) => id in erradas && quantidadeErrada(erradas[id], aceitaFracao, quantidadeDe(montagem, id)))
    );
  // Devolve `true` se há quantidade errada, e leva até ela. Se a busca ou a categoria a esconde, limpa as duas.
  function mostrarErrada(): boolean {
    if (irParaQuantidadeErrada()) return true;
    if (!haErrada()) return false;
    flushSync(() => {
      filtroDaBusca[1]('');
      filtroDaCategoria[1](TODAS);
    });
    return irParaQuantidadeErrada();
  }

  return (
    <>
      <Consulta consulta={consulta} {...textosDoCatalogo(consulta.dataUpdatedAt)}>
        {(produtos) => <CatalogoComBusca {...{ produtos, montagem, filtroDaBusca, filtroDaCategoria, escrever: telas.escrever }} />}
      </Consulta>
      {rascunho && (
        <AcaoDaTela>
          <Link
            href={telas.revisar}
            prefetch={false}
            className={`${botao.button} ${botao.principal}`}
            onClick={(event) => mostrarErrada() && event.preventDefault()}
          >
            {`Revisar pedido (${quantosItens(rascunho.itens.length + rascunho.digitados.length)})`}
          </Link>
        </AcaoDaTela>
      )}
    </>
  );
}

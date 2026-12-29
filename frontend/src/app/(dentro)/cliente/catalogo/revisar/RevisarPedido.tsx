'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import { Cartoes } from '@/components/Cartao';
import Consulta, { Carregando } from '@/components/Consulta';
import { irParaQuantidadeErrada } from '@/components/Quantidade';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { MUDA_COM_CATALOGO, textosDoCatalogo, useCatalogo } from '@/lib/catalogo';
import { diaDaSemana, diaDaSemanaEHora, diaEMes } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { esquecerListas, useGravacao } from '@/lib/envio';
import { useFalhas, useQuantidadesErradas } from '@/lib/memoria';
import { MUDA_COM_PEDIDO, MUDA_COM_UNIDADE_PARA_PEDIR, somar, textosDoTotal, useOpcoesDeEntrega } from '@/lib/pedidos';
import { useRascunho, type ItemDoRascunho, type Rascunho } from '@/lib/rascunho';
import { useQuemEntrou } from '@/lib/sessao';
import { CATALOGO, PEDIDOS, verPedido } from '@/lib/telas';
import { ApiRequestError, criarPedido } from '@/services/api';
import type { ProdutoDoCatalogo, UnidadeDoCatalogo } from '@/types/api';
import ItemComQuantidade from '../../ItemComQuantidade';
import styles from './RevisarPedido.module.css';

const JA_ENVIADO = 'Este pedido já tinha sido enviado, sem as últimas mudanças. Confira como ficou.';
const ENTREGA = ['dataEntrega', 'enderecoId'];

// `atual` vazio: em falta, desativado ou fora do catálogo.
type Linha = ItemDoRascunho & { atual: UnidadeDoCatalogo | null };
type Precos = Map<string, number | null>;

function juntar(itens: ItemDoRascunho[], produtos: ProdutoDoCatalogo[]): Linha[] {
  const unidades = produtos.flatMap(({ nome, disponivel, unidades: lista }) => (disponivel ? lista.map((u) => [u.produtoUnidadeId, { nome, u }] as const) : []));
  const doCatalogo = new Map(unidades);
  return itens.map((item) => {
    const achado = doCatalogo.get(item.produtoUnidadeId);
    return achado ? { ...item, nome: achado.nome, unidade: achado.u.nome, atual: achado.u } : { ...item, atual: null };
  });
}

// O que não pode ser pedido fica fora da conta: a tela pede para tirar.
const contados = (linhas: Linha[]) => linhas.flatMap(({ quantidade, atual }) => (atual ? { quantidade, precoCentavos: atual.precoCentavos } : []));

const textoDoPreco = (centavos: number | null) => (centavos === null ? 'a confirmar' : reais(centavos));

type PropsDoItem = Pick<ComponentProps<typeof ItemComQuantidade>, 'onMudar' | 'errado' | 'onErrado'> & { linha: Linha; enviados: Precos | null };

function Item({ linha, enviados, ...mudanca }: PropsDoItem) {
  const { produtoUnidadeId, nome, unidade, quantidade, atual } = linha;
  const visto = enviados?.get(produtoUnidadeId);
  const marcas = [];
  if (!atual) marcas.push('Não disponível. Tire do pedido.');
  else if (visto !== undefined && visto !== atual.precoCentavos) marcas.push(`Preço novo: ${textoDoPreco(atual.precoCentavos)}`);
  return (
    <ItemComQuantidade
      {...{ nome, unidade, quantidade, marcas, ...mudanca }}
      conteudo={atual?.conteudo}
      preco={atual && { centavos: atual.precoCentavos, aceitaFracao: atual.aceitaFracao }}
    />
  );
}

function Vazio() {
  return (
    <div className={styles.vazio}>
      <p>Seu pedido está vazio.</p>
      <Link href={CATALOGO} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
        Ver catálogo
      </Link>
    </div>
  );
}

type Montagem = ReturnType<typeof useRascunho>;

type PropsDoPedido = { rascunho: Rascunho; montagem: Montagem; produtos: ProdutoDoCatalogo[]; segurar: (enviado: Rascunho | null) => void };

function Pedido({ rascunho, montagem, produtos, segurar }: PropsDoPedido) {
  const client = useQueryClient();
  const { avisarFalha } = useFalhas();
  const { definirEntrega, definirQuantidade, mudarEscrito, marcarTentativa, recusar, concluir, noAparelho } = montagem;
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PEDIDOS, muda: MUDA_COM_PEDIDO });
  const { data: opcoes, errorUpdateCount: falhas } = useOpcoesDeEntrega();
  // Os preços da tentativa recusada, para mostrar quais mudaram.
  const [enviados, setEnviados] = useState<Precos | null>(null);
  const [conferiu, setConferiu] = useState(false);
  const { erradas, marcarErrada } = useQuantidadesErradas();
  // Só enquanto a pessoa digita: o rascunho avisa a tela com um pequeno atraso, e o cursor pularia para o fim.
  // Fora disso vale o do rascunho, que outra aba pode mudar.
  const [digitada, setDigitada] = useState<string | null>(null);
  const campoData = useRef<HTMLSelectElement>(null);
  const campoEndereco = useRef<HTMLSelectElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const alerta = useRef<HTMLDivElement>(null);

  const linhas = juntar(rascunho.itens, produtos);
  const { dataEntrega, enderecoId, digitados } = rascunho;
  const data = opcoes?.datas.find((opcao) => opcao.data === dataEntrega);
  const endereco = opcoes?.enderecos.find((opcao) => opcao.id === enderecoId);

  // A primeira data e o único endereço já vêm escolhidos. Fica gravado: se o horário passar, a data não troca sozinha.
  useEffect(() => {
    if (!opcoes) return;
    const [primeira] = opcoes.datas;
    if (dataEntrega === null && primeira) definirEntrega({ dataEntrega: primeira.data });
    if (enderecoId === null && opcoes.enderecos.length === 1) definirEntrega({ enderecoId: opcoes.enderecos[0].id });
  }, [opcoes, dataEntrega, enderecoId, definirEntrega]);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo. O erro geral é anunciado sozinho.
  useEffect(() => {
    if (erro?.field === 'dataEntrega') campoData.current?.focus();
    else if (erro?.field === 'enderecoId') campoEndereco.current?.focus();
    else if (erro) alerta.current?.scrollIntoView?.({ block: 'center' });
  }, [erro]);

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  let erroDaData = erroDe('dataEntrega');
  let erroDoEndereco = erroDe('enderecoId');
  if (opcoes && !data) {
    if (dataEntrega) erroDaData = `O horário para ${diaEMes(dataEntrega)} acabou.`;
    else if (conferiu) erroDaData = 'Escolha a data.';
  }
  if (opcoes && !endereco) {
    if (enderecoId) erroDoEndereco = 'Este endereço não está mais disponível. Escolha outro.';
    else if (conferiu) erroDoEndereco = 'Escolha o endereço.';
  }

  function mudarQuantidade(linha: Linha, quantidade: number | null) {
    definirQuantidade(linha, quantidade);
    if (quantidade === null) aoTirar(linha.produtoUnidadeId);
  }

  function mudarDoEscrito(chave: string, quantidade: number | null) {
    mudarEscrito(chave, quantidade);
    if (quantidade === null) aoTirar(chave);
  }

  function aoTirar(id: string) {
    marcarErrada(id, null);
    // O botão tocado some com o item.
    titulo.current?.focus({ preventScroll: true });
  }

  function aoEnviar() {
    if (enviando || irParaQuantidadeErrada()) return;
    setConferiu(true);
    if (!data) return campoData.current?.focus();
    if (!endereco) return campoEndereco.current?.focus();
    setEnviados(null);
    // O que vai é o que está na tela, mesmo se outra aba mudou agora.
    if (digitada !== null) definirEntrega({ observacao: digitada });
    const precos: Precos = new Map(linhas.map(({ produtoUnidadeId, atual }) => [produtoUnidadeId, atual?.precoCentavos ?? null]));
    let semAsMudancas = false;
    void gravar({
      acao: async () => {
        const enviado = marcarTentativa();
        // Outra aba esvaziou ou enviou este pedido.
        if (!enviado) throw new ApiRequestError({ code: 'PEDIDO_VAZIO', message: 'Seu pedido está vazio.' });
        segurar(enviado);
        try {
          const { pedido, repetido } = await criarPedido({
            id: enviado.id,
            dataEntrega: data.data,
            enderecoId: endereco.id,
            observacao: enviado.observacao,
            itens: enviado.itens.map(({ produtoUnidadeId, quantidade }) => {
              const precoCentavos = precos.get(produtoUnidadeId) ?? null;
              return { produtoUnidadeId, quantidade, ...(precoCentavos !== null && { precoCentavos }) };
            }),
            ...(enviado.digitados.length > 0 && {
              itensDigitados: enviado.digitados.map(({ nome, unidadeId, quantidade, observacao }) => ({ nome, unidadeId, quantidade, observacao })),
            }),
          });
          const mudouDepois = concluir(enviado);
          semAsMudancas = mudouDepois || (repetido && enviado.mudou);
          if (semAsMudancas) avisarFalha(JA_ENVIADO);
          return pedido;
        } catch (err) {
          segurar(null);
          const code = err instanceof ApiRequestError ? err.code : '';
          recusar(enviado.id, code);
          if (code === 'PRECO_MUDOU') setEnviados(precos);
          if (['PRECO_MUDOU', 'PRODUTO_INDISPONIVEL', 'QUANTIDADE_INTEIRA'].includes(code)) esquecerListas(client, MUDA_COM_CATALOGO);
          if (code === 'UNIDADE_INDISPONIVEL') esquecerListas(client, MUDA_COM_UNIDADE_PARA_PEDIR);
          if (['HORARIO_LIMITE', 'DATA_INVALIDA', 'ENDERECO_INATIVO', 'ENDERECO_NAO_ENCONTRADO'].includes(code)) {
            void client.invalidateQueries({ queryKey: ['opcoes-de-entrega'] });
          }
          throw err;
        }
      },
      aviso: () => (semAsMudancas ? null : 'Pedido enviado.'),
      irPara: ({ id }) => verPedido(id),
      sujeito: 'Seu pedido',
      feito: 'enviado',
    });
  }

  const erroGeral = erro && !ENTREGA.includes(erro.field ?? '') ? erro : null;
  const paraSomar = [...contados(linhas), ...digitados.map(({ quantidade }) => ({ quantidade, precoCentavos: null }))];
  const podeEnviar = opcoes !== undefined && opcoes.enderecos.length > 0;
  return (
    <>
      <div className={styles.tela} inert={enviando}>
        {!opcoes && (falhas > 0 ? <p className={styles.falta}>Para escolher data e endereço, conecte à internet.</p> : <Carregando />)}
        {opcoes && (
          <>
            <Selecao
              ref={campoData}
              rotulo="Data da entrega"
              name="data"
              value={data?.data ?? ''}
              onChange={(event) => {
                limparErro();
                definirEntrega({ dataEntrega: event.target.value });
              }}
              erro={erroDaData}
              dica={data && `Peça até ${diaDaSemanaEHora(data.pedirAte)}.`}
            >
              {!data && (
                <option value="" disabled>
                  Escolha a data
                </option>
              )}
              {opcoes.datas.map((opcao) => (
                <option key={opcao.data} value={opcao.data}>
                  {diaDaSemana(opcao.data)}
                </option>
              ))}
            </Selecao>
            {opcoes.enderecos.length === 0 ? (
              <p className={styles.falta}>Você ainda não tem endereço cadastrado. Peça para cadastrarem.</p>
            ) : (
              <Selecao
                ref={campoEndereco}
                rotulo="Endereço"
                name="endereco"
                value={endereco?.id ?? ''}
                onChange={(event) => {
                  limparErro();
                  definirEntrega({ enderecoId: event.target.value });
                }}
                erro={erroDoEndereco}
                dica={endereco?.referencia ?? undefined}
              >
                {!endereco && (
                  <option value="" disabled>
                    Escolha o endereço
                  </option>
                )}
                {opcoes.enderecos.map(({ id, descricao }) => (
                  <option key={id} value={id}>
                    {descricao}
                  </option>
                ))}
              </Selecao>
            )}
          </>
        )}
        <section className={styles.secao}>
          <h2 ref={titulo} tabIndex={-1} className={styles.titulo}>
            Itens
          </h2>
          <Cartoes>
            {linhas.map((linha) => (
              <Item
                key={linha.produtoUnidadeId}
                linha={linha}
                enviados={enviados}
                onMudar={(quantidade) => mudarQuantidade(linha, quantidade)}
                errado={erradas[linha.produtoUnidadeId]}
                onErrado={(texto) => marcarErrada(linha.produtoUnidadeId, texto)}
              />
            ))}
            {digitados.map(({ chave, nome, unidade, quantidade, aceitaFracao, observacao }) => (
              <ItemComQuantidade
                key={chave}
                {...{ nome, unidade, quantidade, observacao }}
                preco={{ centavos: null, aceitaFracao }}
                onMudar={(nova) => mudarDoEscrito(chave, nova)}
                errado={erradas[chave]}
                onErrado={(texto) => marcarErrada(chave, texto)}
              />
            ))}
          </Cartoes>
        </section>
        <Campo
          rotulo="Observação (opcional)"
          name="observacao"
          autoComplete="off"
          maxLength={200}
          value={digitada ?? rascunho.observacao}
          onChange={(event) => {
            setDigitada(event.target.value);
            definirEntrega({ observacao: event.target.value });
          }}
          onBlur={() => setDigitada(null)}
        />
        {paraSomar.length > 0 && (
          <div className={styles.total}>
            {textosDoTotal(somar(paraSomar)).map((texto) => (
              <p key={texto}>{texto}</p>
            ))}
          </div>
        )}
        {erroGeral && (
          <div ref={alerta} role="alert" className={styles.erro}>
            <p>{erroGeral.message}</p>
            {!['itens', 'itensDigitados'].includes(erroGeral.field ?? '') && noAparelho && <p>Seu pedido continua salvo neste aparelho.</p>}
          </div>
        )}
      </div>
      {podeEnviar && (
        <AcaoDaTela>
          <Button loading={enviando} onClick={aoEnviar}>
            Enviar pedido
          </Button>
        </AcaoDaTela>
      )}
    </>
  );
}

function RevisarDe({ usuarioId }: { usuarioId: string }) {
  const montagem = useRascunho(usuarioId);
  const consulta = useCatalogo(usuarioId);
  // Depois de enviado o rascunho some, e "vazio" piscaria antes de o pedido abrir.
  const [enviado, segurar] = useState<Rascunho | null>(null);
  const rascunho = montagem.rascunho ?? enviado;
  if (!rascunho) return <Vazio />;
  return (
    <Consulta consulta={consulta} {...textosDoCatalogo(consulta.dataUpdatedAt)}>
      {(produtos) => <Pedido rascunho={rascunho} montagem={montagem} produtos={produtos} segurar={segurar} />}
    </Consulta>
  );
}

export default function RevisarPedido() {
  const { usuario } = useQuemEntrou();
  return usuario ? <RevisarDe key={usuario.id} usuarioId={usuario.id} /> : null;
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Formulario from '@/components/ui/Formulario';
import Marcar from '@/components/ui/Marcar';
import Selecao from '@/components/ui/Selecao';
import VerComoFicou from '@/components/VerComoFicou';
import { MUDA_COM_PRODUTO, SO_AO_ABRIR } from '@/lib/catalogo';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { useEnvio, useGravacao } from '@/lib/envio';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { AGUARDANDO } from '@/lib/telas';
import { listarItensAguardando, listarProdutos, resolverItem } from '@/services/api';
import type { ItemAguardando, Produto, Resolucao } from '@/types/api';
import styles from '../Hoje.module.css';

type Forma = Resolucao['forma'];
// O campo de cada forma, com o nome que a API usa no erro.
const CAMPO: Partial<Record<Forma, string>> = { ligar: 'produtoId', cadastrar: 'nome', recusar: 'motivo' };

function OQueFoiPedido({ item }: { item: ItemAguardando }) {
  return (
    <div className={styles.dados}>
      <h2 className={styles.titulo}>{item.nome}</h2>
      <p>{`${mostrarQuantidade(item.quantidade)} ${item.unidade}`}</p>
      {item.observacao && <p>{`Observação: ${item.observacao}`}</p>}
      <p>{item.cliente}</p>
      <p>{`Entrega ${diaDaSemana(item.dataEntrega)}`}</p>
      <p>{item.endereco}</p>
      <p>{`${numeroDaNota(item.notaNumero)}, pedido em ${diaEHora(item.pedidoEm)}`}</p>
      {item.observacaoDoPedido && <p>{`Observação do pedido: ${item.observacaoDoPedido}`}</p>}
    </div>
  );
}

// Só os que a API aceita ligar: disponíveis e com a unidade que o cliente escreveu (RN20 e RN22).
const servem = (produtos: Produto[], unidadeId: string) =>
  produtos.filter(({ ativo, disponivel, unidades }) => ativo && disponivel && unidades.some((u) => u.unidadeId === unidadeId && u.ativa));

function FormularioDeResolver({ item, verComoFicou }: { item: ItemAguardando; verComoFicou: () => Promise<void> }) {
  const [forma, setForma] = useState<Forma | null>(null);
  const [produtoId, setProdutoId] = useState('');
  const [nome, setNome] = useState(item.nome);
  const [motivo, setMotivo] = useState('');
  const [conferiu, setConferiu] = useState(false);
  const muda = forma === 'cadastrar' ? [...MUDA_COM_ITEM_RESOLVIDO, ...MUDA_COM_PRODUTO] : MUDA_COM_ITEM_RESOLVIDO;
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: AGUARDANDO, muda });
  const recarga = useEnvio();
  const consulta = useQuery({ queryKey: ['produtos-para-ligar'], queryFn: ({ signal }) => listarProdutos(signal), ...SO_AO_ABRIR });
  const id = useId();
  const grupo = useRef<HTMLFieldSetElement>(null);
  const campoProduto = useRef<HTMLSelectElement>(null);
  const campoNome = useRef<HTMLInputElement>(null);
  const campoMotivo = useRef<HTMLInputElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'produtoId') campoProduto.current?.focus();
    if (erro?.field === 'nome') campoNome.current?.focus();
    if (erro?.field === 'motivo') campoMotivo.current?.focus();
  }, [erro]);

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  // "Aceitar" não tem campo: ali, todo erro é geral.
  const erroGeral = erro && (!erro.field || !forma || erro.field !== CAMPO[forma]) ? erro.message : undefined;
  const semForma = conferiu && forma === null;

  function escolher(nova: Forma) {
    setForma(nova);
    setConferiu(false);
    limparErro();
  }

  function aoSalvar() {
    setConferiu(true);
    recarga.limparErro();
    if (forma === null) return grupo.current?.focus();
    // Sem nenhum produto que sirva não há campo, e a tela já diz por quê.
    if (forma === 'ligar' && !produtoId) return (campoProduto.current ?? grupo.current)?.focus();
    const resolucao = { ligar: { forma, produtoId }, cadastrar: { forma, nome }, aceitar: { forma }, recusar: { forma, motivo } }[forma] as Resolucao;
    void gravar({ acao: () => resolverItem(item.id, item.versao, resolucao), aviso: 'Item resolvido.', sujeito: `O item ${item.nome}`, feito: 'resolvido' });
  }

  const opcao = (valor: Forma, rotulo: string, dica?: string) => (
    <Marcar type="radio" name="forma" rotulo={rotulo} dica={dica} checked={forma === valor} onChange={() => escolher(valor)} />
  );
  return (
    <Formulario
      erro={erroGeral}
      saida={erro?.code === 'PEDIDO_MUDOU' && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
      botao="Salvar"
      enviando={enviando}
      esperando={recarga.enviando || (forma === 'ligar' && consulta.isPending)}
      onEnviar={aoSalvar}
    >
      <OQueFoiPedido item={item} />
      <fieldset ref={grupo} tabIndex={-1} className={styles.opcoes} aria-describedby={semForma ? `${id}-erro` : undefined}>
        <legend className={styles.pergunta}>O que fazer?</legend>
        {opcao('ligar', 'Ligar a um produto do catálogo')}
        {forma === 'ligar' && (
          <div className={styles.campos}>
            <Consulta consulta={consulta}>
              {(produtos) => {
                const opcoes = servem(produtos, item.unidadeId);
                if (opcoes.length === 0) return <p>Nenhum produto disponível nesta unidade.</p>;
                return (
                  <Selecao
                    ref={campoProduto}
                    rotulo="Produto"
                    name="produto"
                    value={produtoId}
                    onChange={(event) => setProdutoId(event.target.value)}
                    erro={erroDe('produtoId') ?? (conferiu && !produtoId ? 'Escolha o produto.' : undefined)}
                    dica={`Só aparecem produtos disponíveis na unidade ${item.unidade}.`}
                  >
                    <option value="" disabled>
                      Escolha o produto
                    </option>
                    {opcoes.map((produto) => (
                      <option key={produto.id} value={produto.id}>
                        {produto.nome}
                      </option>
                    ))}
                  </Selecao>
                );
              }}
            </Consulta>
          </div>
        )}
        {opcao('cadastrar', 'Cadastrar no catálogo')}
        {forma === 'cadastrar' && (
          <div className={styles.campos}>
            <Campo
              ref={campoNome}
              rotulo="Nome do produto"
              name="nome"
              autoComplete="off"
              maxLength={80}
              value={nome}
              onChange={(event) => setNome(event.target.value)}
              erro={erroDe('nome')}
              dica={`Entra na unidade ${item.unidade}. Foto e categoria você coloca depois, em Produtos.`}
            />
          </div>
        )}
        {opcao('aceitar', 'Aceitar só desta vez', 'Não entra no catálogo.')}
        {opcao('recusar', 'Recusar')}
        {forma === 'recusar' && (
          <div className={styles.campos}>
            <Campo
              ref={campoMotivo}
              rotulo="Motivo"
              name="motivo"
              autoComplete="off"
              maxLength={200}
              value={motivo}
              onChange={(event) => setMotivo(event.target.value)}
              erro={erroDe('motivo')}
              dica="O cliente vai ver este texto."
            />
          </div>
        )}
        {semForma && <ErroDoCampo id={`${id}-erro`}>Escolha o que fazer.</ErroDoCampo>}
      </fieldset>
    </Formulario>
  );
}

const Resolvido = () => <NaoEncontrado texto="Este item já foi resolvido ou saiu do pedido." caminho={AGUARDANDO} acao="Ver itens aguardando" />;

function Aberto({ id }: { id: string }) {
  const consulta = useQuery({
    queryKey: ['formulario-do-item', id],
    // São poucos: não há rota para um só.
    queryFn: async ({ signal }) => (await listarItensAguardando(signal)).find((item) => item.id === id) ?? null,
    ...SO_AO_ABRIR,
  });
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(item) =>
        item ? (
          // A chave recomeça o formulário quando "Ver como ficou" traz o item de novo.
          <FormularioDeResolver key={consulta.dataUpdatedAt} item={item} verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))} />
        ) : (
          <Resolvido />
        )
      }
    </Consulta>
  );
}

export default function ResolverItem() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <Resolvido />;
}

import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import Quantidade, { irParaQuantidadeErrada } from '@/components/Quantidade';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Selecao from '@/components/ui/Selecao';
import { nomeDoProduto } from '@/lib/coleta';
import type { OpcoesDaColeta } from '@/types/api';
import styles from '../Coleta.module.css';
import EscolherProduto from './EscolherProduto';
import type { Escolhido } from './produto';

const MAXIMO_DO_NOME = 80;
// O que a API recusaria.
const temLetra = (texto: string) => /[\p{L}\p{N}]/u.test(texto);
const emUmaLinha = (texto: string) => texto.trim().replace(/\s+/g, ' ');

// O produto, do catálogo ou escrito à mão, e a quantidade. É o começo de Lançar coleta e de Nova encomenda.
// `aoTrocar` avisa que mudou o produto ou a unidade: o que valia só para o anterior, como o preço, precisa sair.
// `quantidadeInicial` é a que já estava gravada, ao corrigir.
export function useProdutoEscolhido(opcoes: OpcoesDaColeta, inicial: Escolhido | null, limparErro: () => void, aoTrocar?: () => void, quantidadeInicial?: number) {
  const [doCatalogo, setDoCatalogo] = useState(inicial);
  // Escrito nesta tela. `null` enquanto não se toca em "Escrever o nome".
  const [aMao, setAMao] = useState<{ nome: string; unidadeId: string } | null>(null);
  const [quantidade, setQuantidade] = useState(quantidadeInicial);
  const [conferiu, setConferiu] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const campoNome = useRef<HTMLInputElement>(null);
  const campoUnidade = useRef<HTMLSelectElement>(null);
  const campoQuantidade = useRef<HTMLDivElement>(null);

  const unidade = opcoes.unidades.find((u) => u.id === aMao?.unidadeId);
  const nomeCerto = aMao !== null && temLetra(aMao.nome);
  const escrito: Escolhido | null = nomeCerto && unidade ? { nome: emUmaLinha(aMao.nome), unidade: unidade.nome, conteudo: null, aceitaFracao: unidade.aceitaFracao, unidadeId: unidade.id } : null;
  const produto = aMao ? escrito : doCatalogo;
  const escolhendo = doCatalogo === null && aMao === null;

  // Ao escolher e ao trocar o produto, o que foi tocado some: o foco vai para o que apareceu.
  const trocou = useRef(false);
  useEffect(() => {
    if (!trocou.current) return;
    trocou.current = false;
    (titulo.current ?? campoNome.current)?.focus();
  }, [doCatalogo, escolhendo]);

  function mudarProduto(novo: Escolhido | null, escrever: string | null = null) {
    trocou.current = true;
    setDoCatalogo(novo);
    setAMao(escrever === null ? null : { nome: escrever.slice(0, MAXIMO_DO_NOME), unidadeId: '' });
    setQuantidade(undefined);
    setConferiu(false);
    limparErro();
    aoTrocar?.();
  }

  function mudarUnidade(unidadeId: string) {
    setAMao((atual) => atual && { ...atual, unidadeId });
    limparErro();
    aoTrocar?.();
  }

  // O aviso da última tentativa não vale para o que mudou depois.
  function mudarNome(nome: string) {
    setAMao((atual) => atual && { ...atual, nome });
    limparErro();
  }

  function mudarQuantidade(nova: number | undefined) {
    setQuantidade(nova);
    limparErro();
  }

  // Ao enviar. Leva ao primeiro campo errado e devolve `false`.
  function conferir(): boolean {
    setConferiu(true);
    if (aMao && !nomeCerto) campoNome.current?.focus();
    else if (aMao && !unidade) campoUnidade.current?.focus();
    else if (irParaQuantidadeErrada()) return false;
    else if (quantidade === undefined) campoQuantidade.current?.querySelector('input')?.focus();
    else return produto !== null;
    return false;
  }

  return { opcoes, doCatalogo, aMao, unidade, nomeCerto, produto, escolhendo, quantidade, conferiu, conferir, mudarNome, mudarProduto, mudarQuantidade, mudarUnidade, campos: { titulo, campoNome, campoUnidade, campoQuantidade } };
}
type Escolha = Omit<ReturnType<typeof useProdutoEscolhido>, 'campos'>;
type Campos = ReturnType<typeof useProdutoEscolhido>['campos'];

export const BuscaDoProduto = ({ escolha: { opcoes, mudarProduto } }: { escolha: Escolha }) => (
  <EscolherProduto produtos={opcoes.produtos} onEscolher={(novo) => mudarProduto(novo)} onEscrever={(nome) => mudarProduto(null, nome)} />
);

type PropsDoProduto = { escolha: Escolha } & Pick<Campos, 'titulo' | 'campoNome' | 'campoUnidade'>;
export function DadosDoProduto({ escolha: { opcoes, doCatalogo, aMao, unidade, nomeCerto, conferiu, mudarNome, mudarProduto, mudarUnidade }, titulo, campoNome, campoUnidade }: PropsDoProduto) {
  return (
    <>
      {aMao ? (
        <>
          <Campo
            ref={campoNome}
            rotulo="Nome do produto"
            name="nome"
            autoComplete="off"
            maxLength={MAXIMO_DO_NOME}
            value={aMao.nome}
            onChange={(event) => mudarNome(event.target.value)}
            erro={conferiu && !nomeCerto ? 'Escreva o nome do produto.' : undefined}
          />
          <Selecao
            ref={campoUnidade}
            rotulo="Unidade"
            name="unidade"
            value={unidade?.id ?? ''}
            onChange={(event) => mudarUnidade(event.target.value)}
            erro={conferiu && !unidade ? 'Escolha a unidade.' : undefined}
          >
            {!unidade && (
              <option value="" disabled>
                Escolha a unidade
              </option>
            )}
            {opcoes.unidades.map(({ id: opcao, nome }) => (
              <option key={opcao} value={opcao}>
                {nome}
              </option>
            ))}
          </Selecao>
        </>
      ) : (
        <h2 ref={titulo} tabIndex={-1} className={styles.titulo}>
          {doCatalogo && nomeDoProduto(doCatalogo)}
        </h2>
      )}
      <button type="button" className={styles.atalho} onClick={() => mudarProduto(null)}>
        Trocar produto
      </button>
    </>
  );
}

type PropsDeQuanto = { escolha: Escolha; campo: RefObject<HTMLDivElement | null>; aceitaZero?: boolean };
// Começa vazia: sugerir seria dizer quanto coletar, encomendar ou contar.
export function QuantoDoProduto({ escolha: { aMao, unidade, produto, quantidade, mudarQuantidade, conferiu }, campo, aceitaZero }: PropsDeQuanto) {
  const id = useId();
  const semQuantidade = conferiu && quantidade === undefined;
  return (
    <div ref={campo} role="group" aria-labelledby={`${id}-quanto`} aria-describedby={semQuantidade ? `${id}-sem` : undefined}>
      <p id={`${id}-quanto`} className={styles.rotulo}>
        Quanto
      </p>
      {/* A chave recomeça o campo ao trocar de unidade, para conferir de novo. */}
      <Quantidade
        key={aMao ? aMao.unidadeId : ''}
        nome={produto ? nomeDoProduto(produto) : 'produto'}
        aceitaFracao={produto?.aceitaFracao ?? unidade?.aceitaFracao ?? true}
        aceitaZero={aceitaZero}
        valor={quantidade}
        onMudar={(nova) => mudarQuantidade(nova ?? undefined)}
      />
      {semQuantidade && <ErroDoCampo id={`${id}-sem`}>Diga quanto.</ErroDoCampo>}
    </div>
  );
}

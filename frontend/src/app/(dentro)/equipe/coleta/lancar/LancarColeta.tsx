'use client';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import AvisoReservado from '@/components/AvisoReservado';
import Consulta, { Carregando } from '@/components/Consulta';
import Quantidade, { irParaQuantidadeErrada } from '@/components/Quantidade';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Formulario from '@/components/ui/Formulario';
import Selecao from '@/components/ui/Selecao';
import {
  coletaDoAparelho, enviarLancamento, esperandoFora, fornecedoresDoDia, lembrarFornecedor, linhaDoLancamento, mesmaLinha, MUDA_COM_LANCAMENTO, nomeDoProduto, OPCOES_DA_COLETA, quantidadesEsperando, TIPO_COLETA, useColeta,
  useOpcoesDaColeta,
} from '@/lib/coleta';
import { diaDaSemana, hojeEmSaoPaulo } from '@/lib/datas';
import { esquecerListas, useGravacao } from '@/lib/envio';
import { colocar, segundosDesde, useFila } from '@/lib/fila';
import { useFalhas } from '@/lib/memoria';
import { mostrarQuantidade } from '@/lib/quantidade';
import { reverSessao, useQuemEntrou } from '@/lib/sessao';
import { COLETA } from '@/lib/telas';
import { useMandarFila } from '@/lib/tiposDeEnvio';
import { ApiRequestError, semResposta } from '@/services/api';
import type { Coleta, CorpoDoLancamento, LancamentoGravado, OpcoesDaColeta, Usuario } from '@/types/api';
import styles from '../Coleta.module.css';
import Lancados from '../Lancados';
import { useColetaAberta } from '../useColetaAberta';
import { useVistaDaColeta } from '../useVistaDaColeta';
import DeQuem, { type FornecedorEscolhido } from './DeQuem';
import EscolherProduto from './EscolherProduto';
import { daLinha, paraEnviar, type Escolhido } from './produto';

const MAXIMO_DO_NOME = 80;
const SEM_LUGAR = 'Este aparelho não conseguiu guardar o lançamento, e não há internet. Não feche esta tela e tente de novo.';
const SEM_REDE = 'Sem internet. Pode lançar: fica guardado no aparelho e vai depois.';
const COM_REDE = 'Se faltar internet, pode lançar: fica guardado no aparelho e vai depois.';
const SEM_LISTAS: QueryKey[] = [];
const SEM_OPCOES = 'Sem internet. Abra a Coleta uma vez com internet para poder lançar sem ela.';
// O que a API recusaria.
const temLetra = (texto: string) => /[\p{L}\p{N}]/u.test(texto);
const emUmaLinha = (texto: string) => texto.trim().replace(/\s+/g, ' ');
// "6 Caixa de Tomate italiano, de João"
const emTexto = ({ quantidade, unidade, nome, fornecedor }: Pick<LancamentoGravado, 'quantidade' | 'unidade' | 'nome' | 'fornecedor'>) => `${mostrarQuantidade(quantidade)} ${unidade} de ${nome}, de ${fornecedor}`;

type Props = {
  usuario: Usuario;
  opcoes: OpcoesDaColeta;
  // O dia de hoje, do servidor ou, sem ele, do aparelho.
  hoje: string;
  deHoje: Coleta | undefined;
  // O dia aberto em Coleta: só o "Já lançados" é dele. O lançamento é sempre de agora.
  dia: string;
  doDia: Coleta | undefined;
  semRede: boolean;
  inicial: Escolhido | null;
  aoLancar: () => void;
};

function FormularioDeLancar({ usuario, opcoes, hoje, deHoje, dia, doDia, semRede, inicial, aoLancar }: Props) {
  const client = useQueryClient();
  const { avisarFalha } = useFalhas();
  const mandar = useMandarFila();
  const fila = useFila(usuario.id);
  // A lista só muda quando o lançamento chega: quem cuida dela é a fila ou o envio direto.
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: COLETA, muda: SEM_LISTAS });
  const [doCatalogo, setDoCatalogo] = useState(inicial);
  // Escrito nesta tela. `null` enquanto não se toca em "Escrever o nome".
  const [aMao, setAMao] = useState<{ nome: string; unidadeId: string } | null>(null);
  const [quantidade, setQuantidade] = useState<number>();
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const ultimos = useMemo(() => fornecedoresDoDia(usuario.id, hoje), [usuario.id, hoje]);
  const [conferiu, setConferiu] = useState(false);
  // O mesmo `id` até ser gravado: reenviar depois de uma resposta perdida não lança duas vezes. `desde` é a hora do lançamento.
  const envio = useRef<{ id: string; desde: number | null } | null>(null);
  // O aparelho não guardou. Daqui em diante, só o envio direto: ele confere o que ficou gravado, se um anterior tiver chegado sem resposta.
  const direto = useRef(false);
  const id = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const campoNome = useRef<HTMLInputElement>(null);
  const campoUnidade = useRef<HTMLSelectElement>(null);
  const campoQuantidade = useRef<HTMLDivElement>(null);
  const grupoDeQuem = useRef<HTMLFieldSetElement>(null);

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
  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'fornecedorId') grupoDeQuem.current?.focus();
  }, [erro]);

  function mudarProduto(novo: Escolhido | null, escrever: string | null = null) {
    trocou.current = true;
    setDoCatalogo(novo);
    setAMao(escrever === null ? null : { nome: escrever.slice(0, MAXIMO_DO_NOME), unidadeId: '' });
    setQuantidade(undefined);
    setConferiu(false);
    limparErro();
  }

  // Devolve o que foi lançado, em texto. `null` quando já há outro aviso.
  async function lancar(certo: Escolhido, quanto: number, deQuem: FornecedorEscolhido): Promise<string | null> {
    const { id: idDoEnvio, desde } = (envio.current = { id: envio.current?.id ?? crypto.randomUUID(), desde: envio.current?.desde ?? Date.now() });
    const corpo: CorpoDoLancamento = { fornecedorId: deQuem.id, quantidade: quanto, ...paraEnviar(certo) };
    const texto = emTexto({ quantidade: quanto, unidade: certo.unidade, nome: certo.nome, fornecedor: deQuem.nome });
    const terminar = () => {
      lembrarFornecedor(usuario.id, hoje, deQuem.id);
      // Quem estava vendo ontem volta para hoje, onde está o que acabou de lançar.
      aoLancar();
    };
    if (!direto.current) {
      if (await colocar({ id: idDoEnvio, pessoaId: usuario.id, tipo: TIPO_COLETA, texto, corpo, em: desde })) {
        terminar();
        void mandar();
        return texto;
      }
      direto.current = true;
    }
    try {
      const { lancamento, repetido } = await enviarLancamento({ id: idDoEnvio, pessoaId: usuario.id, corpo, haSegundos: segundosDesde(desde), desfeito: false });
      esquecerListas(client, MUDA_COM_LANCAMENTO);
      terminar();
      // O primeiro envio tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o primeiro.
      const igual = lancamento.quantidade === quanto && lancamento.fornecedor === deQuem.nome && lancamento.nome === certo.nome && lancamento.unidade === certo.unidade;
      if (!repetido || igual) return emTexto(lancamento);
      avisarFalha(`O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado. Ficou: ${emTexto(lancamento)}. Se estiver errado, anule e lance de novo.`);
      return null;
    } catch (err) {
      if (!(err instanceof ApiRequestError)) throw err;
      if (semResposta(err)) {
        // Pode ter gravado sem a resposta chegar.
        for (const queryKey of MUDA_COM_LANCAMENTO) void client.invalidateQueries({ queryKey });
        throw new ApiRequestError({ code: err.code, message: SEM_LUGAR });
      }
      // Passou do prazo: lançar de novo é com a hora do próximo toque. Nas outras recusas, vale a do primeiro.
      if (err.field === 'haSegundos') envio.current = { id: idDoEnvio, desde: null };
      if (err.code === 'ID_JA_USADO') envio.current = null;
      if (err.code === 'OUTRA_PESSOA') reverSessao(client);
      if (err.code === 'FORNECEDOR_NAO_ENCONTRADO') void client.invalidateQueries({ queryKey: OPCOES_DA_COLETA });
      throw err;
    }
  }

  function aoEnviar() {
    setConferiu(true);
    if (aMao && !nomeCerto) return campoNome.current?.focus();
    if (aMao && !unidade) return campoUnidade.current?.focus();
    if (irParaQuantidadeErrada()) return;
    if (quantidade === undefined) return campoQuantidade.current?.querySelector('input')?.focus();
    if (!fornecedor) return grupoDeQuem.current?.focus();
    if (!produto) return;
    void gravar({
      acao: () => lancar(produto, quantidade, fornecedor),
      aviso: (lancado) => lancado && `Lançado: ${lancado}.`,
      avisoDeFora: (lancado) => (lancado ? `Lançado: ${lancado}.` : undefined),
      sujeito: `O lançamento de ${nomeDoProduto(produto)}`,
      feito: 'gravado',
    });
  }

  if (escolhendo) return <EscolherProduto produtos={opcoes.produtos} onEscolher={(novo) => mudarProduto(novo)} onEscrever={(nome) => mudarProduto(null, nome)} />;

  const jaLancados = produto && doDia && mesmaLinha(doDia.linhas, paraEnviar(produto))?.lancamentos;
  const jaDeHoje = (produto && deHoje?.data === hoje && mesmaLinha(deHoje.linhas, paraEnviar(produto))?.lancamentos) || [];
  // Também o que ainda espera no aparelho: sem sinal é quando mais se lança duas vezes.
  const repetidos = [
    ...jaDeHoje.filter((l) => fornecedor && l.motivoAnulacao === null && l.fornecedor === fornecedor.nome).map((l) => l.quantidade),
    ...(produto && fornecedor ? quantidadesEsperando(esperandoFora(fila, deHoje), paraEnviar(produto), fornecedor.id) : []),
  ];
  const deOutroDia = dia !== hoje;
  const semQuantidade = conferiu && quantidade === undefined;
  const erroDoFornecedor = erro?.field === 'fornecedorId' ? erro.message : undefined;
  return (
    <Formulario erro={erro && !erroDoFornecedor ? erro.message : undefined} botao="Lançar" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      {aMao ? (
        <>
          <Campo
            ref={campoNome}
            rotulo="Nome do produto"
            name="nome"
            autoComplete="off"
            maxLength={MAXIMO_DO_NOME}
            value={aMao.nome}
            onChange={(event) => setAMao({ ...aMao, nome: event.target.value })}
            erro={conferiu && !nomeCerto ? 'Escreva o nome do produto.' : undefined}
          />
          <Selecao
            ref={campoUnidade}
            rotulo="Unidade"
            name="unidade"
            value={unidade?.id ?? ''}
            onChange={(event) => setAMao({ ...aMao, unidadeId: event.target.value })}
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
      {deOutroDia && <p className={styles.aviso}>{`O que você lançar agora entra em hoje, ${diaDaSemana(hoje)}.`}</p>}
      <div ref={campoQuantidade} role="group" aria-labelledby={`${id}-quanto`} aria-describedby={semQuantidade ? `${id}-sem` : undefined}>
        <p id={`${id}-quanto`} className={styles.rotulo}>
          Quanto
        </p>
        {/* A chave recomeça o campo ao trocar de unidade, para conferir de novo. Começa vazio: sugerir seria dizer quanto coletar. */}
        <Quantidade
          key={aMao ? aMao.unidadeId : ''}
          nome={produto ? nomeDoProduto(produto) : 'produto'}
          aceitaFracao={produto?.aceitaFracao ?? unidade?.aceitaFracao ?? true}
          valor={quantidade}
          onMudar={(nova) => setQuantidade(nova ?? undefined)}
        />
        {semQuantidade && <ErroDoCampo id={`${id}-sem`}>Diga quanto.</ErroDoCampo>}
      </div>
      <DeQuem
        ref={grupoDeQuem}
        fornecedores={opcoes.fornecedores}
        ultimos={ultimos}
        escolhido={fornecedor}
        onEscolher={(novo) => {
          setFornecedor(novo);
          limparErro();
        }}
        papel={usuario.papel}
        erro={erroDoFornecedor ?? (conferiu && !fornecedor ? 'Escolha o fornecedor.' : undefined)}
      />
      {/* Sempre na página: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
      <div role="status">
        {repetidos.length > 0 && (
          <p className={styles.aviso}>{`Hoje já tem ${repetidos.map(mostrarQuantidade).join(' e ')} de ${fornecedor?.nome} neste produto. Se for mais uma viagem, pode lançar.`}</p>
        )}
      </div>
      {doDia && jaLancados && (
        <section aria-labelledby={`${id}-lancados`}>
          <h2 id={`${id}-lancados`} className={styles.subtitulo}>
            {deOutroDia ? `Já lançados em ${diaDaSemana(doDia.data)}` : 'Já lançados'}
          </h2>
          <Lancados lancamentos={jaLancados} dia={doDia.data} usuario={usuario} travada={semRede} />
        </section>
      )}
    </Formulario>
  );
}

function Tela({ usuario, id }: { usuario: Usuario; id: string | null }) {
  const { data, consulta, voltarParaHoje } = useColetaAberta(usuario.id);
  const consultaDeHoje = useColeta(usuario.id, '');
  const opcoes = useOpcoesDaColeta(usuario.id);
  const doDia = useVistaDaColeta(usuario, data, consulta);
  const deHoje = useVistaDaColeta(usuario, '', consultaDeHoje);
  const { falha } = useQuemEntrou();
  const semRede = doDia.semRede || deHoje.semRede || (falha !== null && semResposta(falha));

  // O produto da linha tocada. Só espera a lista se ela não estiver na memória nem no aparelho. Depois de aberta, a tela não volta a esperar.
  const [inicial, setInicial] = useState<{ produto: Escolhido | null } | null>(null);
  if (!inicial) {
    const achada = id === null ? undefined : [consulta.data, coletaDoAparelho(usuario.id)?.valor].flatMap((lista) => linhaDoLancamento(lista?.linhas ?? [], id) ?? [])[0];
    if (id === null || achada || !consulta.isLoading) setInicial({ produto: daLinha(achada) });
  }

  if (!opcoes.data) {
    return (
      <Consulta consulta={opcoes} textoSemInternet={SEM_OPCOES}>
        {() => null}
      </Consulta>
    );
  }
  if (!inicial) return <Carregando />;
  // Sem a data do servidor, a do aparelho. É só para os textos.
  const hoje = (semRede ? undefined : deHoje.lista?.hoje) ?? hojeEmSaoPaulo();
  return (
    <>
      <AvisoReservado className={`${styles.aviso} ${styles.semRede}`} normal={COM_REDE} textos={[SEM_REDE]} aviso={semRede ? SEM_REDE : null} />
      <FormularioDeLancar
        {...{ usuario, hoje, semRede }}
        opcoes={opcoes.data}
        deHoje={deHoje.lista}
        dia={doDia.lista?.data ?? (data || hoje)}
        doDia={doDia.lista}
        inicial={inicial.produto}
        aoLancar={voltarParaHoje}
      />
    </>
  );
}

export default function LancarColeta() {
  const { usuario } = useQuemEntrou();
  const id = useSearchParams().get('id');
  return usuario ? <Tela key={`${usuario.id} ${id}`} usuario={usuario} id={id} /> : null;
}

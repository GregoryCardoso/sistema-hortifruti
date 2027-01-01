'use client';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import AvisoReservado from '@/components/AvisoReservado';
import CampoDePreco from '@/components/CampoDePreco';
import Consulta, { Carregando } from '@/components/Consulta';
import Formulario from '@/components/ui/Formulario';
import {
  coletaDoAparelho, enviarLancamento, esperandoFora, fornecedoresDoDia, lembrarFornecedor, linhaDoLancamento, mesmaLinha, MUDA_COM_LANCAMENTO, nomeDoProduto, OPCOES_DA_COLETA, quantidadesEsperando, TIPO_COLETA, useColeta,
  useOpcoesDaColeta,
} from '@/lib/coleta';
import { diaDaSemana, hojeEmSaoPaulo } from '@/lib/datas';
import { lerPreco, mostrarPreco } from '@/lib/dinheiro';
import { esquecerListas, useGravacao } from '@/lib/envio';
import { colocar, recusou, segundosDesde, useFila } from '@/lib/fila';
import { useFalhas } from '@/lib/memoria';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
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
import { daLinha, paraEnviar, type Escolhido } from './produto';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from './ProdutoEscolhido';

const SEM_LUGAR = 'Este aparelho não conseguiu guardar o lançamento, e não há internet. Não feche esta tela e tente de novo.';
const SEM_REDE = 'Sem internet. Pode lançar: fica guardado no aparelho e vai depois.';
const COM_REDE = 'Se faltar internet, pode lançar: fica guardado no aparelho e vai depois.';
const SEM_LISTAS: QueryKey[] = [];
const SEM_OPCOES = 'Sem internet. Abra a Coleta uma vez com internet para poder lançar sem ela.';
const SEM_PRECO = 'Sem preço, você pode pôr depois.';
const SEM_QUANTO = 'Diga quanto para ver o total.';
type EnvioAberto = { id: string; desde: number | null };
const comecarEnvio = (antes: EnvioAberto | null) => ({ id: antes?.id ?? crypto.randomUUID(), desde: antes?.desde ?? Date.now() });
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
  // Só o admin vê e põe o preço (RN61). É de 1 unidade deste produto: não passa para outro.
  const comPreco = usuario.papel === 'admin';
  const [preco, setPreco] = useState('');
  const [reclamarDoPreco, setReclamarDoPreco] = useState(false);
  const campoPreco = useRef<HTMLInputElement>(null);
  const lido = !comPreco || preco.trim() === '' ? null : lerPreco(preco);
  const { campos, ...escolha } = useProdutoEscolhido(opcoes, inicial, limparErro, () => {
    setPreco('');
    setReclamarDoPreco(false);
  });
  const { produto, quantidade, conferiu } = escolha;
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const ultimos = useMemo(() => fornecedoresDoDia(usuario.id, hoje), [usuario.id, hoje]);
  // O mesmo `id` até ser gravado: reenviar depois de uma resposta perdida não lança duas vezes. `desde` é a hora do lançamento.
  const envio = useRef<EnvioAberto | null>(null);
  // O aparelho não guardou. Daqui em diante, só o envio direto: ele confere o que ficou gravado, se um anterior tiver chegado sem resposta.
  const direto = useRef(false);
  // Os preços dos envios diretos deste `id`: a resposta nunca diz qual foi gravado.
  const precosEnviados = useRef(new Set<number | null>());
  const id = useId();
  const grupoDeQuem = useRef<HTMLFieldSetElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'fornecedorId') grupoDeQuem.current?.focus();
  }, [erro]);

  // Devolve o que foi lançado, em texto. `null` quando já há outro aviso.
  async function lancar(certo: Escolhido, quanto: number, deQuem: FornecedorEscolhido, precoCentavos: number | null): Promise<string | null> {
    const { id: idDoEnvio, desde } = (envio.current = comecarEnvio(envio.current));
    const corpo: CorpoDoLancamento = { fornecedorId: deQuem.id, quantidade: quanto, ...(precoCentavos !== null && { precoCentavos }), ...paraEnviar(certo) };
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
    precosEnviados.current.add(precoCentavos);
    try {
      const { lancamento, repetido } = await enviarLancamento({ id: idDoEnvio, pessoaId: usuario.id, corpo, haSegundos: segundosDesde(desde), desfeito: false });
      esquecerListas(client, MUDA_COM_LANCAMENTO);
      terminar();
      // Um envio anterior tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o que chegou.
      const igual = lancamento.quantidade === quanto && lancamento.fornecedor === deQuem.nome && lancamento.nome === certo.nome && lancamento.unidade === certo.unidade;
      if (repetido && igual && precosEnviados.current.size > 1) {
        avisarFalha(`O lançamento já tinha chegado: ${emTexto(lancamento)}. Confira o preço em Preços da compra.`);
        return null;
      }
      if (!repetido || igual) return emTexto(lancamento);
      avisarFalha(`O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado. Ficou: ${emTexto(lancamento)}. Se estiver errado, toque em Corrigir.`);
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
      // Recusado: nada foi gravado, e o próximo envio vale com o preço que tiver. Um defeito no caminho não diz isso.
      if (recusou(err)) precosEnviados.current.clear();
      if (err.code === 'OUTRA_PESSOA') reverSessao(client);
      if (err.code === 'FORNECEDOR_NAO_ENCONTRADO') void client.invalidateQueries({ queryKey: OPCOES_DA_COLETA });
      throw err;
    }
  }

  function aoEnviar() {
    if (!escolha.conferir() || !produto || quantidade === undefined) return;
    if (lido && 'erro' in lido) {
      setReclamarDoPreco(true);
      return campoPreco.current?.focus();
    }
    if (!fornecedor) return grupoDeQuem.current?.focus();
    void gravar({
      acao: () => lancar(produto, quantidade, fornecedor, lido && lido.centavos),
      aviso: (lancado) => lancado && `Lançado: ${lancado}.`,
      avisoDeFora: (lancado) => (lancado ? `Lançado: ${lancado}.` : null),
      sujeito: `O lançamento de ${nomeDoProduto(produto)}`,
      feito: 'gravado',
    });
  }

  if (escolha.escolhendo) return <BuscaDoProduto escolha={escolha} />;

  const jaLancados = produto && doDia && mesmaLinha(doDia.linhas, paraEnviar(produto))?.lancamentos;
  const jaDeHoje = (produto && deHoje?.data === hoje && mesmaLinha(deHoje.linhas, paraEnviar(produto))?.lancamentos) || [];
  // Também o que ainda espera no aparelho: sem sinal é quando mais se lança duas vezes.
  const repetidos = [
    ...jaDeHoje.filter((l) => fornecedor && l.motivoAnulacao === null && l.fornecedor === fornecedor.nome).map((l) => l.quantidade),
    ...(produto && fornecedor ? quantidadesEsperando(esperandoFora(fila, deHoje), paraEnviar(produto), fornecedor.id) : []),
  ];
  const deOutroDia = dia !== hoje;
  const erroDoFornecedor = erro?.field === 'fornecedorId' ? erro.message : undefined;
  return (
    <Formulario erro={erro && !erroDoFornecedor ? erro.message : undefined} botao="Lançar" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <DadosDoProduto escolha={escolha} titulo={campos.titulo} campoNome={campos.campoNome} campoUnidade={campos.campoUnidade} />
      {deOutroDia && <p className={styles.aviso}>{`O que você lançar agora entra em hoje, ${diaDaSemana(hoje)}.`}</p>}
      <QuantoDoProduto escolha={escolha} campo={campos.campoQuantidade} />
      {comPreco && (
        <CampoDePreco
          ref={campoPreco}
          rotulo={`Preço de 1 ${produto?.unidade ?? 'unidade'}, em R$ (opcional)`}
          name="preco"
          total={lido && 'centavos' in lido && quantidade !== undefined ? subtotal(quantidade, lido.centavos) : null}
          vazio={lido ? SEM_QUANTO : SEM_PRECO}
          vazios={[SEM_PRECO, SEM_QUANTO]}
          value={preco}
          erro={reclamarDoPreco && lido && 'erro' in lido ? lido.erro : undefined}
          onChange={(event) => {
            setPreco(event.target.value);
            setReclamarDoPreco(false);
            limparErro();
          }}
          onBlur={() => {
            if (lido && 'centavos' in lido) setPreco(mostrarPreco(lido.centavos));
            else setReclamarDoPreco(true);
          }}
        />
      )}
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

  // O produto da linha tocada. Só espera a lista se ela não estiver na memória nem no aparelho: a do que acabou de ser corrigido vem na próxima. Depois de aberta, a tela não volta a esperar.
  const [inicial, setInicial] = useState<{ produto: Escolhido | null } | null>(null);
  if (!inicial) {
    const achada = id === null ? undefined : [consulta.data, coletaDoAparelho(usuario.id)?.valor].flatMap((lista) => linhaDoLancamento(lista?.linhas ?? [], id) ?? [])[0];
    if (id === null || achada || !consulta.isFetching) setInicial({ produto: daLinha(achada) });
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

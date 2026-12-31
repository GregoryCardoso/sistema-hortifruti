import { isCancelledError, keepPreviousData, queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ler, salvar } from '@/lib/aparelho';
import { semAcento } from '@/lib/busca';
import { MUDA_COM_FORNECEDOR } from '@/lib/cadastros';
import { ESTOQUE, FINANCEIRO, LISTA } from '@/lib/catalogo';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { JaGravado, type Envio, type TipoDeEnvio } from '@/lib/fila';
import { lerGuardado } from '@/lib/quemEntrou';
import { mostrarQuantidade } from '@/lib/quantidade';
import { anularLancamento, ApiRequestError, lancarColeta, verColeta, verOpcoesDaColeta } from '@/services/api';
import type { ABuscar, Coleta, CorpoDoLancamento, LancamentoDaColeta, LancamentoGravado, LinhaDaColeta, OpcoesDaColeta } from '@/types/api';

export const COLETA = ['coleta'];
// Os preços da compra, só do admin. Um lançamento novo, anulado ou que herdou preço muda a lista.
export const COMPRAS = ['compras'];
export const MUDA_COM_PRECO_DA_COMPRA = [COMPRAS, ...MUDA_COM_FORNECEDOR];
export const MUDA_COM_LANCAMENTO = [COLETA, ...MUDA_COM_PRECO_DA_COMPRA, ESTOQUE];
// A data escolhida em Coleta, com o nome dela na memória: Lançar e Anular abrem o lançamento do mesmo dia.
export const DIA_DA_COLETA = 'data-da-coleta';

const textoOuNulo = (valor: unknown) => valor === null || typeof valor === 'string';
const textos = (...valores: unknown[]) => valores.every((valor) => typeof valor === 'string');
const ehLancamento = (l: Partial<LancamentoDaColeta> | null) =>
  textos(l?.id, l?.lancadoEm) && textoOuNulo(l?.fornecedor) && textoOuNulo(l?.motivoAnulacao) && typeof l?.quantidade === 'number' && typeof l.meu === 'boolean';
const ehLinha = (l: Partial<LinhaDaColeta> | null) =>
  textos(l?.tipo, l?.id, l?.nome, l?.unidade) && textoOuNulo(l?.conteudo) && textoOuNulo(l?.unidadeId) && typeof l?.coletado === 'number' && Array.isArray(l.lancamentos) && l.lancamentos.every(ehLancamento);
const ehABuscar = (b: Partial<ABuscar> | null) => textos(b?.fornecedor, b?.nome, b?.unidade) && textoOuNulo(b?.conteudo) && typeof b?.falta === 'number';
function ehColeta(valor: unknown): valor is Coleta {
  const lista = valor as Partial<Coleta> | null;
  return textos(lista?.hoje, lista?.ontem, lista?.data) && Array.isArray(lista?.linhas) && lista.linhas.every(ehLinha) && (lista.aBuscar === undefined || (Array.isArray(lista.aBuscar) && lista.aBuscar.every(ehABuscar)));
}

// A última lista vista, de qualquer data, para abrir sem internet (seção 10).
// A guardada antes de existir encomenda vem sem o que há a buscar.
export function coletaDoAparelho(usuarioId: string) {
  const guardada = ler('coleta', usuarioId, ehColeta);
  return guardada && { ...guardada, valor: { ...guardada.valor, aBuscar: guardada.valor.aBuscar ?? [] } };
}

// `data` vazia é hoje. A resposta anterior continua até a nova chegar, para os dias não sumirem do campo da data.
function consultaDaColeta(client: QueryClient, usuarioId: string, data: string) {
  return queryOptions({
    queryKey: [...COLETA, usuarioId, data],
    queryFn: async ({ signal }) => {
      const lista = await verColeta(data, signal);
      // Resposta que chega depois de sair ou de trocar de conta não pode ficar no aparelho.
      if (!signal.aborted && lerGuardado()?.id === usuarioId) {
        salvar('coleta', usuarioId, lista);
        // A de hoje também pelo dia, para Lançar e Anular abrirem sem esperar.
        if (data === '') client.setQueryData([...COLETA, usuarioId, lista.data], lista);
      }
      return lista;
    },
    ...LISTA,
  });
}
export const useColeta = (usuarioId: string, data: string) => useQuery({ ...consultaDaColeta(useQueryClient(), usuarioId, data), placeholderData: keepPreviousData });

const temAceitaFracao = (u: { aceitaFracao?: unknown } | null) => typeof u?.aceitaFracao === 'boolean';
function ehOpcoes(valor: unknown): valor is OpcoesDaColeta {
  const lido = valor as Partial<OpcoesDaColeta> | null;
  return (
    Array.isArray(lido?.produtos) && Array.isArray(lido.unidades) && Array.isArray(lido.fornecedores) &&
    lido.produtos.every((p) => textos(p?.id, p?.nome) && Array.isArray(p.unidades) && p.unidades.every((u) => textos(u?.produtoUnidadeId, u?.nome) && textoOuNulo(u.conteudo) && temAceitaFracao(u))) &&
    lido.unidades.every((u) => textos(u?.id, u?.nome) && temAceitaFracao(u)) &&
    lido.fornecedores.every((f) => textos(f?.id, f?.nome))
  );
}

export const OPCOES_DA_COLETA = ['opcoes-da-coleta'];
// O que se escolhe em Lançar. Abre com o que está no aparelho, para lançar sem internet, e busca de novo.
export function useOpcoesDaColeta(usuarioId: string) {
  const guardado = () => ler('opcoes-da-coleta', usuarioId, ehOpcoes);
  return useQuery({
    queryKey: [...OPCOES_DA_COLETA, usuarioId],
    queryFn: async ({ signal }) => {
      const opcoes = await verOpcoesDaColeta(signal);
      // Resposta que chega depois de sair ou de trocar de conta não pode ficar no aparelho.
      if (!signal.aborted && lerGuardado()?.id === usuarioId) salvar('opcoes-da-coleta', usuarioId, opcoes);
      return opcoes;
    },
    initialData: () => guardado()?.valor,
    initialDataUpdatedAt: () => guardado()?.em,
    ...LISTA,
  });
}

// O lançamento na fila do aparelho.
export const TIPO_COLETA = 'coleta';
const ehCorpo = (valor: unknown): valor is CorpoDoLancamento => {
  const corpo = valor as Partial<Record<'fornecedorId' | 'quantidade' | 'produtoUnidadeId' | 'nome' | 'unidadeId', unknown>> | null;
  return textos(corpo?.fornecedorId) && typeof corpo?.quantidade === 'number' && (textos(corpo.produtoUnidadeId) || textos(corpo.nome, corpo.unidadeId));
};

const PASSOU_DO_PRAZO = 'Passou de 30 dias e não pode mais entrar com a data certa. Se ainda vale, lance de novo.';
const NAO_ANULA_MAIS = 'Este lançamento foi gravado, e o prazo para você anular já passou. Peça ao dono para anular.';
type DadosDoEnvio = Omit<Parameters<TipoDeEnvio['enviar']>[0], 'corpo'> & { corpo: CorpoDoLancamento };
// O mesmo para a fila e para o envio direto. Repetir é seguro: a API devolve o que está gravado com aquele `id`.
export async function enviarLancamento({ id, pessoaId, corpo, haSegundos, desfeito }: DadosDoEnvio): Promise<{ lancamento: LancamentoGravado; repetido: boolean }> {
  const trocar = (err: unknown, serve: (erro: ApiRequestError) => boolean, novo: (erro: ApiRequestError) => Error) => (err instanceof ApiRequestError && serve(err) ? novo(err) : err);
  let gravado;
  try {
    gravado = await lancarColeta({ id, pessoaId, haSegundos, ...corpo });
  } catch (err) {
    throw trocar(err, ({ field }) => field === 'haSegundos', ({ code, status, field }) => new ApiRequestError({ code, status, field, message: PASSOU_DO_PRAZO }));
  }
  // Só anular não basta: um envio anterior ainda poderia chegar depois.
  if (desfeito) {
    try {
      await anularLancamento(id, { motivo: 'Desfeito antes de ser enviado.', pessoaId });
    } catch (err) {
      // Qualquer recusa daqui é de um lançamento já gravado. Acabou de ser lançado por esta pessoa: não achar é o prazo do funcionário (RN59).
      throw trocar(err, () => true, ({ code, status, field, message }) => new JaGravado({ code, status, field, message: code === 'LANCAMENTO_NAO_ENCONTRADO' ? NAO_ANULA_MAIS : message }));
    }
  }
  return gravado;
}

const VEZES = 5;
export const envioDaColeta: TipoDeEnvio = {
  desfaz: true,
  aoTirar: 'O sistema não aceitou este lançamento. Se ainda vale, lance de novo.',
  enviar: async ({ corpo, ...envio }) => void (await enviarLancamento({ ...envio, corpo: corpo as CorpoDoLancamento })),
  // A lista de hoje precisa ser de uma busca começada agora: a que já está em andamento pode ter saído antes do lançamento.
  // Vale mesmo com Coleta fechada, para a cópia do aparelho ficar certa. As de outros dias só são buscadas se estiverem na tela.
  async depois(client, pessoaId) {
    const todas = [...COLETA, pessoaId];
    await client.cancelQueries({ queryKey: todas });
    // Sem a marca, um relógio atrasado no meio faria a cópia da memória parecer nova.
    await client.invalidateQueries({ queryKey: todas, refetchType: 'none' });
    client.removeQueries({ queryKey: FINANCEIRO, type: 'inactive' });
    for (const queryKey of [...MUDA_COM_PRECO_DA_COMPRA, ESTOQUE]) void client.invalidateQueries({ queryKey });
    const deOutroDia = client.refetchQueries({ queryKey: todas, type: 'active', predicate: ({ queryKey }) => queryKey.at(-1) !== '' });
    for (let vez = 1; ; vez += 1) {
      try {
        await client.fetchQuery(consultaDaColeta(client, pessoaId, ''));
        break;
      } catch (err) {
        // A tela que mostrava a lista fechou, e a busca parou junto. Uma nova também começa depois do lançamento.
        if (!isCancelledError(err) || vez === VEZES) throw err;
      }
    }
    await deOutroDia;
  },
};

// O que espera na fila, menos o que já aparece na lista mostrada: nunca o mesmo lançamento duas vezes.
export function esperandoFora(fila: Envio[] | undefined, lista: Coleta | undefined): Envio[] {
  const naLista = new Set(lista?.linhas.flatMap(({ lancamentos }) => lancamentos.map(({ id }) => id)));
  return (fila ?? []).filter(({ id, tipo, situacao }) => tipo === TIPO_COLETA && situacao !== 'recusado' && !naLista.has(id));
}

// Os últimos fornecedores usados no dia, neste aparelho. O dia é o do servidor.
const ULTIMOS = 6;
type DoDia = { dia: string; ids: string[] };
const ehDoDia = (valor: unknown): valor is DoDia => {
  const lido = valor as Partial<DoDia> | null;
  return textos(lido?.dia) && Array.isArray(lido?.ids) && textos(...lido.ids);
};
export function fornecedoresDoDia(usuarioId: string, dia: string): string[] {
  const guardado = ler('fornecedores-do-dia', usuarioId, ehDoDia)?.valor;
  return guardado?.dia === dia ? guardado.ids : [];
}
export function lembrarFornecedor(usuarioId: string, dia: string, id: string): void {
  if (lerGuardado()?.id !== usuarioId) return;
  salvar('fornecedores-do-dia', usuarioId, { dia, ids: [id, ...fornecedoresDoDia(usuarioId, dia).filter((outro) => outro !== id)].slice(0, ULTIMOS) });
}

type Produto = Pick<LinhaDaColeta, 'nome' | 'unidade' | 'conteudo'>;
// "Tomate italiano, Caixa (20 kg)"
export const nomeDoProduto = ({ nome, unidade, conteudo }: Produto): string => `${nome}, ${unidade}${conteudo ? ` (${conteudo})` : ''}`;

export const linhaDoLancamento = (linhas: LinhaDaColeta[], id: string | null) => linhas.find(({ lancamentos }) => lancamentos.some((l) => l.id === id));
// O mesmo produto em outro dia. O escrito à mão é o mesmo pelo nome e pela unidade, como na soma.
const chaveDoNome = (nome: string) => semAcento(nome).trim().replace(/\s+/g, ' ');
type QualProduto = { produtoUnidadeId: string } | { nome: string; unidadeId: string };
export const mesmaLinha = (linhas: LinhaDaColeta[], produto: QualProduto) =>
  linhas.find((l) =>
    'produtoUnidadeId' in produto
      ? l.tipo === 'produto' && l.id === produto.produtoUnidadeId
      : l.tipo === 'escrito' && l.unidadeId === produto.unidadeId && chaveDoNome(l.nome) === chaveDoNome(produto.nome)
  );
// Quanto deste produto, deste fornecedor, foi lançado hoje e ainda espera na fila. O dia é o do aparelho, que também deu a hora.
export function quantidadesEsperando(esperando: Envio[], produto: QualProduto, fornecedorId: string): number[] {
  const mesmo = (corpo: CorpoDoLancamento) =>
    'produtoUnidadeId' in produto
      ? 'produtoUnidadeId' in corpo && corpo.produtoUnidadeId === produto.produtoUnidadeId
      : 'nome' in corpo && corpo.unidadeId === produto.unidadeId && chaveDoNome(corpo.nome) === chaveDoNome(produto.nome);
  return esperando.flatMap(({ corpo, desfeito, em }) =>
    !desfeito && hojeEmSaoPaulo(em) === hojeEmSaoPaulo() && ehCorpo(corpo) && corpo.fornecedorId === fornecedorId && mesmo(corpo) ? corpo.quantidade : []
  );
}

// "10, de João e Maria". Só os que contam. Sem fornecedor, só a marcação de antes de ele existir.
export function resumoDaLinha({ coletado, lancamentos }: LinhaDaColeta): string {
  const valem = lancamentos.filter(({ motivoAnulacao }) => motivoAnulacao === null);
  const nomes = [...new Set(valem.flatMap(({ fornecedor }) => fornecedor ?? []))];
  const de = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0];
  const semNome = valem.some(({ fornecedor }) => fornecedor === null);
  return [mostrarQuantidade(coletado), de && `de ${de}`, semNome && (de ? 'e uma parte sem fornecedor' : 'sem fornecedor')].filter(Boolean).join(', ');
}

import type {
  AlteracaoDoPedido, ApiFailure, ApiSuccess, CatalogoDoCliente, Cliente, ClienteDaLista, ClienteParaPedir, Coleta, Compras, Configuracao, ContaDoFornecedor, ConviteAberto, DadosDaPessoa, DadosDoCliente, DadosDoEndereco, DadosDoFornecedor, DadosDoPedido, DadosDoProduto, EdicaoDoItem, Emissao, EncomendaCompleta, Encomendas, Endereco, Entregas,
  AReceber, FiltrosDasNotas, Fornecedor, Inicio, NotaPaga, NovoPagamento, PagamentoAberto, PagamentoFeito, Recebidos, UsoDoCredito, FornecedorDaLista, ItemAguardando, ItemResolvido, LancamentoGravado, LinkGerado, MinhaNotaAberta, MinhasNotas, NotaDaEntrega, NotaDoAdmin, NotaDoDia, NotaEntregue, NotasAchadas, NovaEncomenda, NovaPerda, NovoLancamento, NovoPagamentoAoFornecedor, OpcoesDaColeta, OpcoesDeEntrega, OpcoesDoPedido, OutraNota, PagamentoAoFornecedor, Painel, Pedido, PedidoDaEquipe, PedidoDaLista, PedidosPendentes, PedidosPorProduto, Perda, Perdas, Pessoa, PrecoDaCompra, PrecoNovo, PrecosDoDia, PrecosLancados, Produto, ProdutoDoCatalogo, Resolucao, Sessao, SituacaoDaMinhaNota, SituacaoDasEncomendas, Unidade,
  Lancamento, LancamentoAberto, LancamentoParaGravar, Exportacao, LancamentosDoMes, Metodo, OpcoesDoFinanceiro,
  CorrecaoDaVenda, CorrecaoDoLancamento,
  Contagem, Estoque, FaltaNaNota, NovaContagem, NovaVendaNaPedra, UnidadeParaPedir, Usuario, VendaNaPedra, VendasDoDia,
  FinanceiroAPagar, FinanceiroAReceber, ResumoFinanceiro,
  MaisVendidos, MinhasEntregas, OrigemDaVenda, RecebidoPorPessoa,
} from '@/types/api';

const BASE = '/api';
const TIMEOUT_MS = 15_000;
// A foto pode subir devagar com sinal fraco.
const PRAZO_DA_FOTO_MS = 60_000;
// Um mês cheio são quatro arquivos grandes.
const PRAZO_DA_EXPORTACAO_MS = 60_000;

type ErrorInfo = { code: string; message: string; status?: number; field?: string };

// `message` já vem pronta para a tela. `status` só existe quando o servidor respondeu.
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly field?: string;

  constructor({ code, message, status, field }: ErrorInfo) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

// O servidor nem chegou a responder.
export function semResposta(error: Error): boolean {
  return error instanceof ApiRequestError && ['SEM_CONEXAO', 'TEMPO_ESGOTADO'].includes(error.code);
}

// A sessão acabou, ou a pessoa mudou de papel. Senha errada também é 401, mas não é isto.
export function sessaoPerdida(error: unknown): boolean {
  return error instanceof ApiRequestError && ['SEM_SESSAO', 'SEM_PERMISSAO'].includes(error.code);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSuccess<T>(body: unknown): body is ApiSuccess<T> {
  return isObject(body) && body.success === true && 'data' in body;
}

function isFailure(body: unknown): body is ApiFailure {
  return (
    isObject(body) &&
    body.success === false &&
    isObject(body.error) &&
    typeof body.error.code === 'string' &&
    typeof body.error.message === 'string'
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  // `Blob` vai como está, com o próprio tipo. O resto vai em JSON.
  body?: unknown;
  signal?: AbortSignal;
  prazoMs?: number;
};

function montarCorpo(body: unknown): Pick<RequestInit, 'headers' | 'body'> {
  if (body === undefined) return {};
  if (body instanceof Blob) return { headers: { 'Content-Type': body.type }, body };
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export async function request<T>(path: string, { method = 'GET', body, signal, prazoMs = TIMEOUT_MS }: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), prazoMs);
  // Quem chamou também pode desistir.
  const desistir = () => controller.abort();
  if (signal?.aborted) desistir();
  signal?.addEventListener('abort', desistir);

  let response: Response;
  let text: string;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      ...montarCorpo(body),
      signal: controller.signal,
    });
    // A leitura também conta no limite de tempo.
    text = await response.text();
  } catch {
    throw controller.signal.aborted
      ? new ApiRequestError({ code: 'TEMPO_ESGOTADO', message: 'O sistema demorou para responder. Tente de novo.' })
      : new ApiRequestError({ code: 'SEM_CONEXAO', message: 'Sem conexão com o sistema. Confira sua internet.' });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', desistir);
  }

  const { ok, status } = response;
  const parsed = parseJson(text);
  if (ok && isSuccess<T>(parsed)) return parsed.data;
  if (!ok && isFailure(parsed)) throw new ApiRequestError({ ...parsed.error, status });
  throw new ApiRequestError({
    code: 'RESPOSTA_INVALIDA',
    message: 'O sistema respondeu de um jeito inesperado. Tente de novo.',
    status,
  });
}

export async function getSessao(signal?: AbortSignal): Promise<Usuario | null> {
  return (await request<Sessao>('/sessao', { signal })).usuario;
}

export function entrar(dados: { telefone: string; senha: string }): Promise<Sessao> {
  return request<Sessao>('/sessao', { method: 'POST', body: dados });
}

export function sair(): Promise<Sessao> {
  return request<Sessao>('/sessao', { method: 'DELETE' });
}

// O token vai no corpo, nunca no endereço.
export function abrirConvite(token: string): Promise<ConviteAberto> {
  return request<ConviteAberto>('/convites/abrir', { method: 'POST', body: { token } });
}

export function usarConvite(dados: { token: string; senha: string }): Promise<Sessao> {
  return request<Sessao>('/convites/usar', { method: 'POST', body: dados });
}

export async function listarUnidades(signal?: AbortSignal): Promise<Unidade[]> {
  return (await request<{ unidades: Unidade[] }>('/unidades', { signal })).unidades;
}

export async function criarUnidade(nome: string): Promise<Unidade> {
  return (await request<{ unidade: Unidade }>('/unidades', { method: 'POST', body: { nome } })).unidade;
}

export async function alterarUnidade(id: string, dados: { nome?: string; ativo?: boolean }): Promise<Unidade> {
  return (await request<{ unidade: Unidade }>(`/unidades/${encodeURIComponent(id)}`, { method: 'PATCH', body: dados })).unidade;
}

export async function listarProdutos(signal?: AbortSignal): Promise<Produto[]> {
  return (await request<{ produtos: Produto[] }>('/produtos', { signal })).produtos;
}

const doProduto = (id: string) => `/produtos/${encodeURIComponent(id)}`;

export async function buscarProduto(id: string, signal?: AbortSignal): Promise<Produto> {
  return (await request<{ produto: Produto }>(doProduto(id), { signal })).produto;
}

export async function criarProduto(dados: DadosDoProduto): Promise<Produto> {
  return (await request<{ produto: Produto }>('/produtos', { method: 'POST', body: dados })).produto;
}

// `versao` é a que estava na tela: se alguém salvou depois, a API recusa.
export async function alterarProduto(id: string, dados: DadosDoProduto & { versao: number }): Promise<Produto> {
  return (await request<{ produto: Produto }>(doProduto(id), { method: 'PUT', body: dados })).produto;
}

export async function ligarProduto(id: string, ativo: boolean): Promise<Produto> {
  return (await request<{ produto: Produto }>(doProduto(id), { method: 'PATCH', body: { ativo } })).produto;
}

export async function enviarFoto(id: string, foto: Blob): Promise<Produto> {
  const opcoes = { method: 'PUT', body: foto, prazoMs: PRAZO_DA_FOTO_MS } as const;
  return (await request<{ produto: Produto }>(`${doProduto(id)}/foto`, opcoes)).produto;
}

export async function tirarFoto(id: string): Promise<Produto> {
  return (await request<{ produto: Produto }>(`${doProduto(id)}/foto`, { method: 'DELETE' })).produto;
}

export async function verCatalogo(signal?: AbortSignal): Promise<ProdutoDoCatalogo[]> {
  return (await request<{ produtos: ProdutoDoCatalogo[] }>('/catalogo', { signal })).produtos;
}

export async function verUnidadesParaPedir(signal?: AbortSignal): Promise<UnidadeParaPedir[]> {
  return (await request<{ unidades: UnidadeParaPedir[] }>('/catalogo/unidades', { signal })).unidades;
}

export function verOpcoesDeEntrega(signal?: AbortSignal): Promise<OpcoesDeEntrega> {
  return request<OpcoesDeEntrega>('/opcoes-de-entrega', { signal });
}

// `repetido`: este id já tinha sido gravado, e o pedido devolvido é o de antes.
export function criarPedido(dados: DadosDoPedido): Promise<{ pedido: Pedido; repetido: boolean }> {
  return request<{ pedido: Pedido; repetido: boolean }>('/pedidos', { method: 'POST', body: dados });
}

export async function listarClientesParaPedir(signal?: AbortSignal): Promise<ClienteParaPedir[]> {
  return (await request<{ clientes: ClienteParaPedir[] }>('/pedir-para', { signal })).clientes;
}

const paraCliente = (id: string) => `/pedir-para/${encodeURIComponent(id)}`;

export function verCatalogoDoCliente(clienteId: string, signal?: AbortSignal): Promise<CatalogoDoCliente> {
  return request<CatalogoDoCliente>(`${paraCliente(clienteId)}/catalogo`, { signal });
}

export function verOpcoesDoCliente(clienteId: string, signal?: AbortSignal): Promise<OpcoesDoPedido> {
  return request<OpcoesDoPedido>(`${paraCliente(clienteId)}/opcoes-de-entrega`, { signal });
}

export function criarPedidoPara(clienteId: string, dados: DadosDoPedido): Promise<PedidoDaEquipe> {
  return request<PedidoDaEquipe>(`${paraCliente(clienteId)}/pedidos`, { method: 'POST', body: dados });
}

export async function listarPedidos(signal?: AbortSignal): Promise<PedidoDaLista[]> {
  return (await request<{ pedidos: PedidoDaLista[] }>('/pedidos', { signal })).pedidos;
}

const doPedido = (id: string) => `/pedidos/${encodeURIComponent(id)}`;

export async function buscarPedido(id: string, signal?: AbortSignal): Promise<Pedido> {
  return (await request<{ pedido: Pedido }>(doPedido(id), { signal })).pedido;
}

export async function alterarPedido(id: string, dados: AlteracaoDoPedido): Promise<Pedido> {
  return (await request<{ pedido: Pedido }>(doPedido(id), { method: 'PUT', body: dados })).pedido;
}

export async function cancelarPedido(id: string): Promise<Pedido> {
  return (await request<{ pedido: Pedido }>(`${doPedido(id)}/cancelar`, { method: 'POST' })).pedido;
}

export function verInicio(signal?: AbortSignal): Promise<Inicio> {
  return request<Inicio>('/inicio', { signal });
}

export async function listarItensAguardando(signal?: AbortSignal): Promise<ItemAguardando[]> {
  return (await request<{ itens: ItemAguardando[] }>('/itens-aguardando', { signal })).itens;
}

// `versao` é a do pedido que estava na tela: se ele mudou depois, a API recusa.
export async function resolverItem(id: string, versao: number, { forma, ...campos }: Resolucao): Promise<ItemResolvido> {
  const caminho = `/itens-aguardando/${encodeURIComponent(id)}/${forma}`;
  return (await request<{ item: ItemResolvido }>(caminho, { method: 'POST', body: { versao, ...campos } })).item;
}

export function verPrecos(signal?: AbortSignal): Promise<PrecosDoDia> {
  return request<PrecosDoDia>('/precos', { signal });
}

export function lancarPrecos(precos: PrecoNovo[]): Promise<PrecosLancados> {
  return request<PrecosLancados>('/precos', { method: 'POST', body: { precos } });
}

export async function definirPrecoDoItem(id: string, valorCentavos: number): Promise<{ id: string; nome: string; precoCentavos: number }> {
  const caminho = `/precos/itens/${encodeURIComponent(id)}`;
  return (await request<{ item: { id: string; nome: string; precoCentavos: number } }>(caminho, { method: 'POST', body: { valorCentavos } })).item;
}

// As do próprio cliente. `situacao` vazia são todas; `depoisDe` é o id da última já mostrada.
export function listarMinhasNotas(situacao: SituacaoDaMinhaNota | '', depoisDe: string, signal?: AbortSignal): Promise<MinhasNotas> {
  const filtros = new URLSearchParams(Object.entries({ situacao, depoisDe }).filter(([, valor]) => valor !== '')).toString();
  return request<MinhasNotas>(filtros ? `/minhas-notas?${filtros}` : '/minhas-notas', { signal });
}

export async function verMinhaNota(id: string, signal?: AbortSignal): Promise<MinhaNotaAberta> {
  return (await request<{ nota: MinhaNotaAberta }>(`/minhas-notas/${encodeURIComponent(id)}`, { signal })).nota;
}

export function listarNotas({ numero, ...outros }: FiltrosDasNotas, signal?: AbortSignal): Promise<NotasAchadas> {
  const filtros = Object.entries(numero ? { numero } : outros).filter(([, valor]) => valor !== '');
  return request<NotasAchadas>(`/notas?${new URLSearchParams(filtros)}`, { signal });
}

const daNota = (id: string) => `/notas/${encodeURIComponent(id)}`;

export async function buscarNota(id: string, signal?: AbortSignal): Promise<NotaDoAdmin> {
  return (await request<{ nota: NotaDoAdmin }>(daNota(id), { signal })).nota;
}

export async function editarItemDaNota(itemId: string, dados: EdicaoDoItem): Promise<NotaDoAdmin> {
  return (await request<{ nota: NotaDoAdmin }>(`/notas/itens/${encodeURIComponent(itemId)}`, { method: 'PUT', body: dados })).nota;
}

export async function alterarPedidoDaNota(pedidoId: string, dados: { versao: number; observacao: string }): Promise<NotaDoAdmin> {
  return (await request<{ nota: NotaDoAdmin }>(`/notas/pedidos/${encodeURIComponent(pedidoId)}`, { method: 'PUT', body: dados })).nota;
}

export async function cancelarPedidoDaNota(pedidoId: string, dados: { versao: number; motivo: string }): Promise<NotaDoAdmin> {
  return (await request<{ nota: NotaDoAdmin }>(`/notas/pedidos/${encodeURIComponent(pedidoId)}/cancelar`, { method: 'POST', body: dados })).nota;
}

// No banco e na API, emitir é confirmar.
export async function emitirNota(id: string, dados: Emissao): Promise<NotaDoAdmin> {
  return (await request<{ nota: NotaDoAdmin }>(`${daNota(id)}/confirmar`, { method: 'POST', body: dados })).nota;
}

export async function listarOutrasNotas(id: string, data: string, signal?: AbortSignal): Promise<OutraNota[]> {
  return (await request<{ notas: OutraNota[] }>(`${daNota(id)}/outras?${new URLSearchParams({ data })}`, { signal })).notas;
}

export async function reabrirNota(id: string): Promise<NotaDoAdmin> {
  return (await request<{ nota: NotaDoAdmin }>(`${daNota(id)}/reabrir`, { method: 'POST' })).nota;
}

export async function cancelarNota(id: string, dados: { marca: string; motivo: string }): Promise<NotaDoAdmin> {
  return (await request<{ nota: NotaDoAdmin }>(`${daNota(id)}/cancelar`, { method: 'POST', body: dados })).nota;
}

// Sem data, o servidor usa hoje.
export function verPainel(data: string, signal?: AbortSignal): Promise<Painel> {
  return request<Painel>(data ? `/painel?${new URLSearchParams({ data })}` : '/painel', { signal });
}

// Sem data, o servidor traz todas.
export function verPedidosPendentes(data: string, signal?: AbortSignal): Promise<PedidosPendentes> {
  return request<PedidosPendentes>(data ? `/painel/pedidos?${new URLSearchParams({ data })}` : '/painel/pedidos', { signal });
}

// Sem data, a soma é de todas.
export function somarPorProduto(data: string, signal?: AbortSignal): Promise<PedidosPorProduto> {
  return request<PedidosPorProduto>(data ? `/painel/pedidos/por-produto?${new URLSearchParams({ data })}` : '/painel/pedidos/por-produto', { signal });
}

export async function buscarNotaDoDia(id: string, signal?: AbortSignal): Promise<NotaDoDia> {
  return (await request<{ nota: NotaDoDia }>(`/painel/notas/${encodeURIComponent(id)}`, { signal })).nota;
}

export function verEntregas(signal?: AbortSignal): Promise<Entregas> {
  return request<Entregas>('/entregas', { signal });
}

export async function verEntrega(id: string, signal?: AbortSignal): Promise<NotaDaEntrega> {
  return (await request<{ nota: NotaDaEntrega }>(`/entregas/${encodeURIComponent(id)}`, { signal })).nota;
}

// Ou saem todas, ou nenhuma. Repetir é seguro: a que já está em rota não dá erro.
export function sairParaARota(notas: string[]): Promise<{ sairam: number }> {
  return request<{ sairam: number }>('/entregas/sair', { method: 'POST', body: { notas } });
}

// Foto e conclusão em um envio só. Repetir com o mesmo `id` é seguro. `marca` é a da nota que a pessoa viu.
type EnvioDaEntrega = { id: string; pessoaId: string; corpo: { notaId: string; marca: string; foto: Blob }; haSegundos: number };
export function entregarNota({ id, pessoaId, corpo: { notaId, marca, foto }, haSegundos }: EnvioDaEntrega): Promise<{ entrega: NotaEntregue; repetido: boolean }> {
  const dados = new URLSearchParams({ pessoaId, haSegundos: String(haSegundos), marca });
  return request(`/entregas/${encodeURIComponent(notaId)}/fotos/${id}?${dados}`, { method: 'PUT', body: foto, prazoMs: PRAZO_DA_FOTO_MS });
}

// A foto só abre com a sessão de quem pode ver a nota.
export const enderecoDaFoto = (fotoId: string): string => `${BASE}/fotos/entregas/${fotoId}`;

export async function verAReceber(signal?: AbortSignal): Promise<AReceber[]> {
  return (await request<{ clientes: AReceber[] }>('/receber', { signal })).clientes;
}

// O servidor divide o valor entre as notas. Repetir com o mesmo `id` é seguro: `repetido` diz que já estava gravado.
export function lancarPagamento(corpo: NovoPagamento): Promise<{ pagamento: PagamentoFeito; repetido: boolean }> {
  return request('/pagamentos', { method: 'POST', body: corpo });
}

export function usarCredito(corpo: UsoDoCredito): Promise<{ uso: { notas: NotaPaga[] }; repetido: boolean }> {
  return request('/pagamentos/credito', { method: 'POST', body: corpo });
}

// `data` vazia é hoje.
export function verRecebidos(data: string, signal?: AbortSignal): Promise<Recebidos> {
  return request<Recebidos>(data ? `/pagamentos?${new URLSearchParams({ data })}` : '/pagamentos', { signal });
}

export async function buscarPagamento(id: string, signal?: AbortSignal): Promise<PagamentoAberto> {
  return (await request<{ pagamento: PagamentoAberto }>(`/pagamentos/${encodeURIComponent(id)}`, { signal })).pagamento;
}

// Repetir devolve o que está gravado, com o primeiro motivo.
export async function estornarPagamento(id: string, motivo: string, aplicacoesVistas: string[]): Promise<PagamentoAberto> {
  return (await request<{ pagamento: PagamentoAberto }>(`/pagamentos/${encodeURIComponent(id)}/estornar`, { method: 'POST', body: { motivo, aplicacoesVistas } })).pagamento;
}

// `data` vazia é hoje.
export function verVendasDaPedra(data: string, signal?: AbortSignal): Promise<VendasDoDia> {
  return request<VendasDoDia>(data ? `/vendas-pedra?${new URLSearchParams({ data })}` : '/vendas-pedra', { signal });
}

// Repetir com o mesmo `id` é seguro: `repetido` diz que já estava gravada.
export function venderNaPedra(dados: NovaVendaNaPedra): Promise<{ venda: VendaNaPedra; repetido: boolean }> {
  return request('/vendas-pedra', { method: 'POST', body: dados });
}

export async function anularVendaNaPedra(id: string, motivo: string): Promise<VendaNaPedra> {
  return (await request<{ venda: VendaNaPedra }>(`/vendas-pedra/${encodeURIComponent(id)}/anular`, { method: 'POST', body: { motivo } })).venda;
}

// Anula a errada e grava a certa de uma vez. Repetir com o mesmo `id` é seguro, como ao lançar.
export function corrigirVendaNaPedra(errada: string, dados: CorrecaoDaVenda): Promise<{ venda: VendaNaPedra; repetido: boolean }> {
  return request(`/vendas-pedra/${encodeURIComponent(errada)}/corrigir`, { method: 'POST', body: dados });
}

// Sem data, o servidor usa hoje.
export function verColeta(data: string, signal?: AbortSignal): Promise<Coleta> {
  return request<Coleta>(data ? `/coleta?${new URLSearchParams({ data })}` : '/coleta', { signal });
}

export function verOpcoesDaColeta(signal?: AbortSignal): Promise<OpcoesDaColeta> {
  return request<OpcoesDaColeta>('/coleta/opcoes', { signal });
}

export function lancarColeta(dados: NovoLancamento): Promise<{ lancamento: LancamentoGravado; repetido: boolean }> {
  return request<{ lancamento: LancamentoGravado; repetido: boolean }>('/coleta/lancamentos', { method: 'POST', body: dados });
}

export async function anularLancamento(id: string, dados: { motivo: string; pessoaId: string }): Promise<LancamentoGravado> {
  return (await request<{ lancamento: LancamentoGravado }>(`/coleta/lancamentos/${encodeURIComponent(id)}/anular`, { method: 'POST', body: dados })).lancamento;
}

export function corrigirLancamento(errado: string, dados: CorrecaoDoLancamento): Promise<{ lancamento: LancamentoGravado; repetido: boolean }> {
  return request(`/coleta/lancamentos/${encodeURIComponent(errado)}/corrigir`, { method: 'POST', body: dados });
}

// Sem `data`, os lançamentos sem preço de todos os dias.
export function verCompras(data: string, signal?: AbortSignal): Promise<Compras> {
  return request<Compras>(`/compras${data ? `?${new URLSearchParams({ data })}` : ''}`, { signal });
}

export function lancarPrecosDaCompra(precos: PrecoDaCompra[]): Promise<{ precosSalvos: number }> {
  return request<{ precosSalvos: number }>('/compras/precos', { method: 'POST', body: { precos } });
}

const daEncomenda = (id: string) => `/encomendas/${encodeURIComponent(id)}`;

export function listarEncomendas(situacao: SituacaoDasEncomendas, signal?: AbortSignal): Promise<Encomendas> {
  return request<Encomendas>(`/encomendas?${new URLSearchParams({ situacao })}`, { signal });
}

export async function buscarEncomenda(id: string, signal?: AbortSignal): Promise<EncomendaCompleta> {
  return (await request<{ encomenda: EncomendaCompleta }>(daEncomenda(id), { signal })).encomenda;
}

export function encomendar(dados: NovaEncomenda): Promise<{ encomenda: EncomendaCompleta; repetido: boolean }> {
  return request<{ encomenda: EncomendaCompleta; repetido: boolean }>('/encomendas', { method: 'POST', body: dados });
}

// `vistoCentavos` é o preço que estava na tela. Sem ele, não havia.
export async function definirPrecoDaEncomenda(id: string, dados: { precoCentavos: number; vistoCentavos?: number }): Promise<EncomendaCompleta> {
  return (await request<{ encomenda: EncomendaCompleta }>(`${daEncomenda(id)}/preco`, { method: 'POST', body: dados })).encomenda;
}

export async function cancelarEncomenda(id: string, motivo: string): Promise<EncomendaCompleta> {
  return (await request<{ encomenda: EncomendaCompleta }>(`${daEncomenda(id)}/cancelar`, { method: 'POST', body: { motivo } })).encomenda;
}

export async function listarClientes(signal?: AbortSignal): Promise<ClienteDaLista[]> {
  return (await request<{ clientes: ClienteDaLista[] }>('/clientes', { signal })).clientes;
}

const doCliente = (id: string) => `/clientes/${encodeURIComponent(id)}`;

export async function buscarCliente(id: string, signal?: AbortSignal): Promise<Cliente> {
  return (await request<{ cliente: Cliente }>(doCliente(id), { signal })).cliente;
}

export async function criarCliente(dados: DadosDoCliente): Promise<Cliente> {
  return (await request<{ cliente: Cliente }>('/clientes', { method: 'POST', body: dados })).cliente;
}

export async function alterarCliente(id: string, dados: DadosDoCliente & { versao: number }): Promise<Cliente> {
  return (await request<{ cliente: Cliente }>(doCliente(id), { method: 'PUT', body: dados })).cliente;
}

export async function ligarCliente(id: string, ativo: boolean): Promise<Cliente> {
  return (await request<{ cliente: Cliente }>(doCliente(id), { method: 'PATCH', body: { ativo } })).cliente;
}

const doEndereco = (clienteId: string, id: string) => `${doCliente(clienteId)}/enderecos/${encodeURIComponent(id)}`;

export async function criarEndereco(clienteId: string, dados: DadosDoEndereco): Promise<Endereco> {
  return (await request<{ endereco: Endereco }>(`${doCliente(clienteId)}/enderecos`, { method: 'POST', body: dados })).endereco;
}

export async function alterarEndereco(clienteId: string, id: string, dados: DadosDoEndereco & { versao: number }): Promise<Endereco> {
  return (await request<{ endereco: Endereco }>(doEndereco(clienteId, id), { method: 'PUT', body: dados })).endereco;
}

export async function ligarEndereco(clienteId: string, id: string, ativo: boolean): Promise<Endereco> {
  return (await request<{ endereco: Endereco }>(doEndereco(clienteId, id), { method: 'PATCH', body: { ativo } })).endereco;
}

export async function listarFornecedores(signal?: AbortSignal): Promise<FornecedorDaLista[]> {
  return (await request<{ fornecedores: FornecedorDaLista[] }>('/fornecedores', { signal })).fornecedores;
}

const doFornecedor = (id: string) => `/fornecedores/${encodeURIComponent(id)}`;

export async function buscarConfiguracao(signal?: AbortSignal): Promise<Configuracao> {
  return (await request<{ configuracao: Configuracao }>('/configuracoes', { signal })).configuracao;
}

// `versao` é a que estava na tela: se alguém salvou depois, a API recusa.
export async function alterarConfiguracao(dados: Omit<Configuracao, 'exemplos'>): Promise<Configuracao> {
  return (await request<{ configuracao: Configuracao }>('/configuracoes', { method: 'PUT', body: dados })).configuracao;
}

export async function buscarFornecedor(id: string, signal?: AbortSignal): Promise<Fornecedor> {
  return (await request<{ fornecedor: Fornecedor }>(doFornecedor(id), { signal })).fornecedor;
}

export async function criarFornecedor(dados: DadosDoFornecedor): Promise<Fornecedor> {
  return (await request<{ fornecedor: Fornecedor }>('/fornecedores', { method: 'POST', body: dados })).fornecedor;
}

export async function alterarFornecedor(id: string, dados: DadosDoFornecedor & { versao: number }): Promise<Fornecedor> {
  return (await request<{ fornecedor: Fornecedor }>(doFornecedor(id), { method: 'PUT', body: dados })).fornecedor;
}

export async function ligarFornecedor(id: string, ativo: boolean): Promise<Fornecedor> {
  return (await request<{ fornecedor: Fornecedor }>(doFornecedor(id), { method: 'PATCH', body: { ativo } })).fornecedor;
}

// `mes` vazio é o de hoje.
export function verContaDoFornecedor(id: string, mes: string, signal?: AbortSignal): Promise<ContaDoFornecedor> {
  return request<ContaDoFornecedor>(`${doFornecedor(id)}/conta${mes ? `?${new URLSearchParams({ mes })}` : ''}`, { signal });
}

// Do próprio fornecedor: quem ele é vem da sessão. `mes` vazio é o de hoje.
export function verMinhasEntregas(mes: string, signal?: AbortSignal): Promise<MinhasEntregas> {
  return request<MinhasEntregas>(`/minhas-entregas${mes ? `?${new URLSearchParams({ mes })}` : ''}`, { signal });
}

export function pagarFornecedor(id: string, pagamento: NovoPagamentoAoFornecedor): Promise<{ pagamento: PagamentoAoFornecedor; repetido: boolean }> {
  return request<{ pagamento: PagamentoAoFornecedor; repetido: boolean }>(`${doFornecedor(id)}/pagamentos`, { method: 'POST', body: pagamento });
}

export async function estornarPagamentoAoFornecedor(id: string, pagamentoId: string, motivo: string): Promise<PagamentoAoFornecedor> {
  const { pagamento } = await request<{ pagamento: PagamentoAoFornecedor }>(`${doFornecedor(id)}/pagamentos/${encodeURIComponent(pagamentoId)}/estornar`, { method: 'POST', body: { motivo } });
  return pagamento;
}

// `busca` é o período, como `mes=2026-11`. Vazia é o mês de hoje.
export function verResumoFinanceiro(busca: string, signal?: AbortSignal): Promise<ResumoFinanceiro> {
  return request<ResumoFinanceiro>(`/financeiro/resumo${busca && `?${busca}`}`, { signal });
}

export function verFinanceiroAReceber(signal?: AbortSignal): Promise<FinanceiroAReceber> {
  return request<FinanceiroAReceber>('/financeiro/a-receber', { signal });
}

export function verFinanceiroAPagar(signal?: AbortSignal): Promise<FinanceiroAPagar> {
  return request<FinanceiroAPagar>('/financeiro/a-pagar', { signal });
}

// `busca` como em `verResumoFinanceiro`.
export function verRecebidoPorPessoa(busca: string, signal?: AbortSignal): Promise<RecebidoPorPessoa> {
  return request<RecebidoPorPessoa>(`/financeiro/recebido${busca && `?${busca}`}`, { signal });
}

export function verMaisVendidos(busca: string, origem: OrigemDaVenda, signal?: AbortSignal): Promise<MaisVendidos> {
  return request<MaisVendidos>(`/financeiro/mais-vendidos?${busca && `${busca}&`}origem=${origem}`, { signal });
}

export function verOpcoesDoFinanceiro(signal?: AbortSignal): Promise<OpcoesDoFinanceiro> {
  return request<OpcoesDoFinanceiro>('/financeiro/opcoes', { signal });
}

// `mes` vazio é o de hoje.
export function listarLancamentos(mes: string, signal?: AbortSignal): Promise<LancamentosDoMes> {
  return request<LancamentosDoMes>(`/financeiro/lancamentos${mes && `?mes=${mes}`}`, { signal });
}

const doLancamento = (id: string) => `/financeiro/lancamentos/${encodeURIComponent(id)}`;

export function buscarLancamento(id: string, signal?: AbortSignal): Promise<LancamentoAberto> {
  return request<LancamentoAberto>(doLancamento(id), { signal });
}

// `repetido`: já estava gravado, e volta como ficou, que pode não ser o que foi enviado agora.
type LancamentoFeito = { lancamento: Lancamento; repetido: boolean };
export function lancarNoFinanceiro(dados: LancamentoParaGravar): Promise<LancamentoFeito> {
  return request<LancamentoFeito>('/financeiro/lancamentos', { method: 'POST', body: dados });
}

export function pagarDespesa(id: string, dados: { pagoEm: string; metodo?: Metodo }): Promise<LancamentoFeito> {
  return request<LancamentoFeito>(`${doLancamento(id)}/pagar`, { method: 'POST', body: dados });
}

export async function anularNoFinanceiro(id: string, motivo: string): Promise<Lancamento> {
  return (await request<{ lancamento: Lancamento }>(`${doLancamento(id)}/anular`, { method: 'POST', body: { motivo } })).lancamento;
}

// Uma foto por lançamento. Se já tinha, vale a primeira.
export function guardarComprovante(id: string, foto: Blob): Promise<LancamentoFeito> {
  return request<LancamentoFeito>(`${doLancamento(id)}/comprovante`, { method: 'PUT', body: foto, prazoMs: PRAZO_DA_FOTO_MS });
}

// Só abre com a sessão de um admin.
export const enderecoDoComprovante = (id: string): string => `${BASE}/fotos/comprovantes/${encodeURIComponent(id)}`;

// Os quatro arquivos do mês saem do mesmo instante, em uma resposta só.
export function exportarMes(mes: string, signal?: AbortSignal): Promise<Exportacao> {
  return request<Exportacao>(`/financeiro/exportar?${new URLSearchParams({ mes })}`, { signal, prazoMs: PRAZO_DA_EXPORTACAO_MS });
}

export function listarPerdas(signal?: AbortSignal): Promise<Perdas> {
  return request<Perdas>('/perdas', { signal });
}

export function lancarPerda(dados: NovaPerda): Promise<{ perda: Perda; repetido: boolean }> {
  return request<{ perda: Perda; repetido: boolean }>('/perdas', { method: 'POST', body: dados });
}

export async function anularPerda(id: string, motivo: string): Promise<Perda> {
  return (await request<{ perda: Perda }>(`/perdas/${encodeURIComponent(id)}/anular`, { method: 'POST', body: { motivo } })).perda;
}

export function corrigirPerda(errada: string, dados: NovaPerda): Promise<{ perda: Perda; repetido: boolean }> {
  return request(`/perdas/${encodeURIComponent(errada)}/corrigir`, { method: 'POST', body: dados });
}

export function verEstoque(signal?: AbortSignal): Promise<Estoque> {
  return request<Estoque>('/estoque', { signal });
}

export function contarProduto(dados: NovaContagem): Promise<{ contagem: Contagem; repetido: boolean }> {
  return request<{ contagem: Contagem; repetido: boolean }>('/estoque/contagens', { method: 'POST', body: dados });
}

// Só um aviso: emitir não espera por ele mais do que isto.
const PRAZO_DO_AVISO_MS = 5_000;
export function verFaltaNaNota(notaId: string, signal?: AbortSignal): Promise<FaltaNaNota> {
  return request<FaltaNaNota>(`/estoque/notas/${encodeURIComponent(notaId)}`, { signal, prazoMs: PRAZO_DO_AVISO_MS });
}

export async function listarEquipe(signal?: AbortSignal): Promise<Pessoa[]> {
  return (await request<{ pessoas: Pessoa[] }>('/perfis', { signal })).pessoas;
}

export async function listarPessoasDoCliente(clienteId: string, signal?: AbortSignal): Promise<Pessoa[]> {
  return (await request<{ pessoas: Pessoa[] }>(`${doCliente(clienteId)}/pessoas`, { signal })).pessoas;
}

export async function listarPessoasDoFornecedor(id: string, signal?: AbortSignal): Promise<Pessoa[]> {
  return (await request<{ pessoas: Pessoa[] }>(`${doFornecedor(id)}/pessoas`, { signal })).pessoas;
}

const daPessoa = (id: string) => `/perfis/${encodeURIComponent(id)}`;

export async function buscarPessoa(id: string, signal?: AbortSignal): Promise<Pessoa> {
  return (await request<{ pessoa: Pessoa }>(daPessoa(id), { signal })).pessoa;
}

// Cadastra a pessoa e já devolve o link dela. Sem `clienteId` nem `fornecedorId`, é da equipe.
export function convidarPessoa(dados: DadosDaPessoa & { clienteId?: string; fornecedorId?: string }): Promise<LinkGerado> {
  return request<LinkGerado>('/convites', { method: 'POST', body: dados });
}

export function gerarNovoLink(id: string): Promise<LinkGerado> {
  return request<LinkGerado>(`${daPessoa(id)}/convite`, { method: 'POST' });
}

export async function alterarPessoa(id: string, dados: DadosDaPessoa & { versao: number }): Promise<Pessoa> {
  return (await request<{ pessoa: Pessoa }>(daPessoa(id), { method: 'PUT', body: dados })).pessoa;
}

export async function ligarPessoa(id: string, ativo: boolean): Promise<Pessoa> {
  return (await request<{ pessoa: Pessoa }>(daPessoa(id), { method: 'PATCH', body: { ativo } })).pessoa;
}

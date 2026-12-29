// @vitest-environment jsdom
// Preços do dia e Preço do item, dentro da moldura e com uma API falsa que confere e preenche como o servidor.
import '@testing-library/jest-dom/vitest';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { ItemAvulso, PrecoDoDia, PrecoNovo } from '@/types/api';
import PrecoDoItem from './item/PrecoDoItem';
import PrecosDoDia from './PrecosDoDia';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const DESDE = '2026-12-27T11:00:00.000Z';
const linha = (nome: string, unidade: string, dados: Partial<PrecoDoDia> = {}): PrecoDoDia => ({
  produtoUnidadeId: `${nome} ${unidade}`, nome, categoria: null, unidade, conteudo: null, disponivel: true, ativo: true, precoCentavos: null, desde: null, itensSemPreco: 0, ...dados,
});
const JILO: ItemAvulso = { id: 'i1', nome: 'Jiló', unidade: 'Caixa', quantidade: 2, observacao: 'bem verde', cliente: 'Mercado do João', dataEntrega: '2026-12-28', notaNumero: 7 };
const CAIXA = 'Tomate italiano, Caixa (20 kg)';
const COUVE = 'Couve manteiga, Molho';

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let precos: PrecoDoDia[];
let avulsos: ItemAvulso[];
let api: Record<string, (corpo: never) => Response | Promise<Response>>;

function lancar({ precos: novos }: { precos: PrecoNovo[] }) {
  if (novos.length === 0) return recusa(400, 'SEM_PRECO_NOVO', 'Digite ao menos um preço.', 'precos');
  const atual = (id: string) => precos.find((p) => p.produtoUnidadeId === id)!;
  const trocados = novos.filter((n) => n.valorCentavos !== atual(n.produtoUnidadeId).precoCentavos);
  const mudaram = trocados.filter((n) => (n.vistoCentavos ?? null) !== atual(n.produtoUnidadeId).precoCentavos);
  if (mudaram.length > 0) return recusa(409, 'PRECO_JA_MUDOU', `Outra pessoa mudou o preço: ${atual(mudaram[0].produtoUnidadeId).nome}. Confira e salve de novo.`, 'precos');
  const itensPreenchidos = novos.reduce((soma, n) => soma + atual(n.produtoUnidadeId).itensSemPreco, 0);
  precos = precos.map((p) => {
    const novo = novos.find((n) => n.produtoUnidadeId === p.produtoUnidadeId);
    if (!novo) return p;
    return { ...p, itensSemPreco: 0, precoCentavos: novo.valorCentavos, desde: trocados.includes(novo) ? '2026-12-28T12:30:00.000Z' : p.desde };
  });
  return ok({ precosSalvos: trocados.length, itensPreenchidos });
}
function definir({ valorCentavos }: { valorCentavos: number }) {
  if (!avulsos.some((item) => item.id === 'i1')) return recusa(409, 'ITEM_COM_PRECO', 'Este item já tem preço.');
  avulsos = [];
  return ok({ item: { id: 'i1', nome: 'Jiló', precoCentavos: valorCentavos } });
}

beforeEach(() => {
  precos = [
    linha('Couve manteiga', 'Molho', { itensSemPreco: 3, categoria: 'Folhas' }),
    linha('Rúcula', 'Molho', { disponivel: false, ativo: false, precoCentavos: 300, desde: DESDE, itensSemPreco: 2 }),
    linha('Tomate italiano', 'Caixa', { conteudo: '20 kg', precoCentavos: 7500, desde: DESDE }),
    linha('Tomate italiano', 'Kg'),
  ];
  avulsos = [JILO];
  api = {
    'GET /api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }), 'GET /api/precos': () => ok({ precos, avulsos }), 'POST /api/precos': lancar, 'POST /api/precos/itens/i1': definir,
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method, body }: RequestInit) => api[`${method} ${url}`]((body ? JSON.parse(body as string) : undefined) as never)));
  HTMLDialogElement.prototype.showModal = function abrir() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function fechar() {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const abrirLista = async () => {
  const tela = abrir(<PrecosDoDia />, '/equipe/mais/precos/');
  await screen.findByLabelText('Buscar produto');
  return tela;
};
const campo = (nome: string) => screen.getByLabelText(`Preço em R$ de ${nome}`);
const digitar = (nome: string, value: string) => {
  fireEvent.change(campo(nome), { target: { value } });
  fireEvent.blur(campo(nome));
};
const abrirPergunta = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar preços' }));
const pergunta = () => screen.queryByRole('dialog');
const confirmar = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar' }));
const buscar = (value: string) => fireEvent.change(screen.getByLabelText('Buscar produto'), { target: { value } });
const texto = () => screen.getByRole('main').textContent;
const enviados = () => vi.mocked(fetch).mock.calls.filter(([, o]) => o?.method === 'POST').map(([, o]) => JSON.parse(o!.body as string));

test('as três seções, com o que cada linha mostra', async () => {
  await abrirLista();
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent).slice(0, 3)).toEqual(['Só desta vez (1)', 'Itens esperando preço (2)', 'Outros produtos']);
  const cartao = within(screen.getByRole('main')).getByRole('link');
  expect(cartao).toHaveTextContent('Jiló, 2 CaixaMercado do JoãoEntrega segunda, 28/12');
  expect(cartao).toHaveAttribute('href', expect.stringContaining('/equipe/mais/precos/item'));
  const [, esperando, outros] = screen.getAllByRole('list').filter((lista) => screen.getByRole('main').contains(lista));
  expect(within(esperando).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    `${COUVE}3 itens sem preçoPreço em R$Sem preço`, 'Rúcula, Molho2 itens sem preçoDesativadoEm faltaPreço em R$Desde 27/12, 08:00',
  ]);
  expect(within(outros).getAllByRole('listitem').map((li) => li.textContent)).toEqual([`${CAIXA}Preço em R$Desde 27/12, 08:00`, 'Tomate italiano, KgPreço em R$Sem preço']);
  expect(campo(CAIXA)).toHaveValue('75,00');
  expect(campo(CAIXA)).toHaveAttribute('inputmode', 'decimal');
  expect(campo(COUVE)).toHaveValue('');
  expect(texto()).toContain('O preço vale até você trocar. Trocar não muda item que já tem preço.');
});

test('salva as mudadas e as que têm valor e item esperando; a pergunta conta e destaca o zero; a lista volta nova', async () => {
  await abrirLista();
  digitar(COUVE, '0');
  digitar(CAIXA, '80.5');
  expect([campo(COUVE), campo(CAIXA)].map((c) => (c as HTMLInputElement).value)).toEqual(['0,00', '80,50']);
  abrirPergunta();
  expect(pergunta()).toHaveAccessibleName('Salvar 3 preços?');
  expect(pergunta()?.textContent?.replaceAll('\u00a0', ' ')).toContain(`5 itens sem preço vão receber o valor. Item que já tem preço não muda. R$ 0,00 em ${COUVE}.`);
  confirmar();
  confirmar();
  expect(await screen.findByText('2 preços salvos. 5 itens receberam preço.')).toBeInTheDocument();
  expect(enviados()).toEqual([{
    precos: [
      { produtoUnidadeId: 'Couve manteiga Molho', valorCentavos: 0 }, { produtoUnidadeId: 'Rúcula Molho', valorCentavos: 300, vistoCentavos: 300 },
      { produtoUnidadeId: 'Tomate italiano Caixa', valorCentavos: 8050, vistoCentavos: 7500 },
    ],
  }]);
  await waitFor(() => expect(pergunta()).toBeNull());
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  await waitFor(() => expect(screen.queryByText(/Itens esperando preço/)).toBeNull());
  expect(campo(CAIXA)).toHaveValue('80,50');
  expect(campo(CAIXA)).toHaveAccessibleDescription('Desde 28/12, 09:30');
  // Outro envio funciona, e sem mudança não há o que enviar.
  abrirPergunta();
  await waitFor(() => expect(screen.getByText('Nenhum preço para salvar.')).toHaveFocus());
  expect(pergunta()).toBeNull();
  digitar('Tomate italiano, Kg', '4,5');
  abrirPergunta();
  expect(pergunta()).toHaveAccessibleName('Salvar 1 preço?');
  confirmar();
  expect(await screen.findByText('1 preço salvo.')).toBeInTheDocument();
});

test('lançar esquece as notas já vistas: a pendência antiga não volta à tela', async () => {
  let client!: QueryClient;
  function Espiao() {
    client = useQueryClient();
    return null;
  }
  abrir(<><Espiao /><PrecosDoDia /></>, '/equipe/mais/precos/');
  await screen.findByLabelText('Buscar produto');
  client.setQueryData(['notas', 'n1'], { pendencias: 1 });
  digitar(COUVE, '3');
  abrirPergunta();
  confirmar();
  await screen.findByText(/itens receberam preço/);
  expect(client.getQueryData(['notas', 'n1'])).toBeUndefined();
});

test('o texto errado não abre a pergunta e recebe o foco, também se a busca o esconde', async () => {
  await abrirLista();
  digitar(COUVE, '1.500');
  await waitFor(() => expect(campo(COUVE)).toHaveAccessibleDescription(/^Use só números e vírgula, como 75,50\./));
  buscar('tomate');
  expect(screen.queryByLabelText(`Preço em R$ de ${COUVE}`)).toBeNull();
  abrirPergunta();
  expect(pergunta()).toBeNull();
  await waitFor(() => expect(campo(COUVE)).toHaveFocus());
  expect(screen.getByLabelText('Buscar produto')).toHaveValue('');
  expect(campo(COUVE)).toHaveValue('1.500');
  // Onde nunca houve preço, vazio não é erro. Onde havia, é.
  digitar(COUVE, '');
  digitar(CAIXA, '');
  abrirPergunta();
  await waitFor(() => expect(campo(CAIXA)).toHaveFocus());
  expect(campo(CAIXA)).toHaveAccessibleDescription(/^Digite o preço\./);
  expect(campo(COUVE)).not.toHaveAttribute('aria-invalid');
  digitar(CAIXA, '100000');
  abrirPergunta();
  await waitFor(() => expect(campo(CAIXA)).toHaveAccessibleDescription(/^Use um valor até R\$ 99\.999,99\./));
  expect(enviados()).toEqual([]);
});

test('outra pessoa mudou o preço: fecha a pergunta, mantém o digitado, mostra o de agora, e salvar de novo grava o digitado', async () => {
  await abrirLista();
  digitar(CAIXA, '90');
  precos = precos.map((p) => (p.unidade === 'Caixa' ? { ...p, precoCentavos: 8000 } : p));
  buscar('rúcula');
  abrirPergunta();
  confirmar();
  // Primeiro na pergunta, enquanto ela fecha, e depois na tela.
  await waitFor(() => expect(pergunta()).toBeNull());
  // Na linha do produto, à vista de quem está no campo.
  const daLinha = campo(CAIXA).closest('li')!;
  expect(within(daLinha).getByRole('alert')).toHaveTextContent('Outra pessoa mudou o preço: Tomate italiano. Confira e salve de novo.');
  await waitFor(() => expect(campo(CAIXA)).toHaveFocus());
  expect(campo(CAIXA)).toHaveValue('90,00');
  expect(texto()?.replaceAll('\u00a0', ' ')).toContain('Preço de agora: R$ 80,00');
  abrirPergunta();
  confirmar();
  expect(await screen.findByText('1 preço salvo. 2 itens receberam preço.')).toBeInTheDocument();
  expect(enviados().at(-1).precos).toContainEqual({ produtoUnidadeId: 'Tomate italiano Caixa', valorCentavos: 9000, vistoCentavos: 8000 });
  await waitFor(() => expect(texto()).not.toContain('Preço de agora'));
  expect(texto()).not.toContain('Outra pessoa mudou');
});

test('sem internet ao salvar: a pergunta mostra o erro, e o digitado continua, também ao sair e voltar', async () => {
  const { rerender } = await abrirLista();
  digitar(COUVE, '2,5');
  digitar(CAIXA, 'x');
  digitar(CAIXA, '75');
  api['POST /api/precos'] = semRede;
  abrirPergunta();
  confirmar();
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Sem conexão com o sistema. Confira sua internet.');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voltar' }));
  digitar(CAIXA, '1.500');
  const ir = (conteudo: React.ReactNode, endereco: string) => {
    window.history.replaceState(null, '', endereco);
    rerender(<Area>{conteudo}</Area>);
  };
  ir(<PrecoDoItem />, '/equipe/mais/precos/item/?id=i1');
  await screen.findByRole('button', { name: 'Salvar' });
  ir(<PrecosDoDia />, '/equipe/mais/precos/');
  await screen.findByLabelText('Buscar produto');
  expect(campo(COUVE)).toHaveValue('2,50');
  expect(campo(CAIXA)).toHaveValue('1.500');
  expect(campo(CAIXA)).toHaveAttribute('aria-invalid', 'true');
  digitar(CAIXA, '75');
  expect(campo(CAIXA)).toHaveValue('75,00');
  api['POST /api/precos'] = lancar;
  abrirPergunta();
  confirmar();
  expect(await screen.findByText('1 preço salvo. 5 itens receberam preço.')).toBeInTheDocument();
});

test('quem sai antes da resposta é avisado onde estiver, e o que foi salvo não volta como digitado', async () => {
  const { rerender } = await abrirLista();
  digitar(COUVE, '2,5');
  let responder = () => {};
  api['POST /api/precos'] = (corpo) => new Promise((resolve) => (responder = () => resolve(lancar(corpo))));
  abrirPergunta();
  confirmar();
  await waitFor(() => expect(enviados()).toHaveLength(1));
  window.history.replaceState(null, '', '/equipe/mais/precos/item/');
  rerender(<Area><PrecoDoItem /></Area>);
  responder();
  expect(await screen.findByText('A lista de preços foi salva.')).toBeInTheDocument();
  precos = precos.map((p) => (p.nome === 'Couve manteiga' ? { ...p, precoCentavos: 999 } : p));
  window.history.replaceState(null, '', '/equipe/mais/precos/');
  rerender(<Area><PrecosDoDia /></Area>);
  await waitFor(() => expect(campo(COUVE)).toHaveValue('9,99'));
});

test('busca por nome e categoria, busca vazia, nenhum produto e falha', async () => {
  await abrirLista();
  buscar('folhas');
  expect(screen.getAllByLabelText(/^Preço em R\$ de/)).toHaveLength(1);
  expect(screen.queryByText(/Só desta vez/)).toBeNull();
  buscar('jilo');
  expect(screen.getByRole('heading', { name: 'Só desta vez (1)' })).toBeInTheDocument();
  buscar('xuxu');
  expect(texto()).toContain('Nenhum produto encontrado para “xuxu”.');
  cleanup();
  [precos, avulsos] = [[], []];
  abrir(<PrecosDoDia />, '/equipe/mais/precos/');
  expect(await screen.findByText('Nenhum produto cadastrado.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Salvar preços' })).toBeNull();
  cleanup();
  api['GET /api/precos'] = semRede;
  abrir(<PrecosDoDia />, '/equipe/mais/precos/');
  expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
});

test('preço do item: mostra o pedido, acompanha o total, confere o campo e volta para a lista', async () => {
  abrir(<PrecoDoItem />, '/equipe/mais/precos/item/?id=i1');
  const salvar = await screen.findByRole('button', { name: 'Salvar' });
  expect(texto()).toContain('Jiló2 CaixaObservação: bem verdeMercado do JoãoEntrega segunda, 28/12Nota 0007');
  const preco = screen.getByLabelText('Preço de 1 Caixa, em R$');
  fireEvent.click(salvar);
  await waitFor(() => expect(preco).toHaveFocus());
  expect(preco).toHaveAccessibleDescription('Digite o preço.');
  fireEvent.change(preco, { target: { value: '75' } });
  fireEvent.blur(preco);
  expect(preco).toHaveValue('75,00');
  expect(texto()?.replaceAll('\u00a0', ' ')).toContain('Total R$ 150,00');
  api['POST /api/precos/itens/i1'] = () => recusa(400, 'PRECO_INVALIDO', 'Use um valor até R$ 99.999,99.', 'valorCentavos');
  fireEvent.click(salvar);
  await waitFor(() => expect(preco).toHaveAccessibleDescription('Use um valor até R$ 99.999,99.'));
  await waitFor(() => expect(preco).toHaveFocus());
  api['POST /api/precos/itens/i1'] = definir;
  fireEvent.click(salvar);
  fireEvent.click(salvar);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/mais/precos/'));
  expect(enviados()).toEqual(Array(2).fill({ valorCentavos: 7500 }));
});

test('preço do item: já resolvido por outro admin mostra o erro; fora da lista ou sem id mostra a saída', async () => {
  abrir(<PrecoDoItem />, '/equipe/mais/precos/item/?id=i1');
  const preco = await screen.findByLabelText('Preço de 1 Caixa, em R$');
  avulsos = [];
  fireEvent.change(preco, { target: { value: '1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(await screen.findByText('Este item já tem preço.')).toBeInTheDocument();
  expect(preco).toHaveValue('1');
  for (const endereco of ['?id=i1', '']) {
    cleanup();
    abrir(<PrecoDoItem />, `/equipe/mais/precos/item/${endereco}`);
    expect(await screen.findByText('Este item já tem preço ou saiu do pedido.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver preços do dia' })).toHaveAttribute('href', expect.stringContaining('/equipe/mais/precos'));
  }
});

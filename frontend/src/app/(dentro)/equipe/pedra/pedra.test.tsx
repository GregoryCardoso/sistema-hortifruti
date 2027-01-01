// @vitest-environment jsdom
// Venda na pedra, as vendas do dia e anular, dentro da moldura e com uma API falsa. O jsdom não tem onde guardar a fila: aqui tudo vai direto.
// Com a fila, em pedra.fila.test.tsx.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { contaDaVenda, corpoDaVenda, mesmaVenda, tocarNaForma, totalDosItens, VENDA_VAZIA, type ItemDaVenda, type VendaAberta } from '@/lib/pedra';
import type { VendaNaPedra, VendasDoDia } from '@/types/api';
import ListaAReceber from '../receber/ListaAReceber';
import AnularVenda from './anular/AnularVenda';
import AdicionarProduto from './produto/AdicionarProduto';
import Envios from '../envios/Envios';
import ListaDeVendas from './vendas/ListaDeVendas';
import Venda from './VendaNaPedra';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const PEDRA = '/equipe/pedra/';
const gravada = (mais: Partial<VendaNaPedra> = {}): VendaNaPedra => ({
  id: 'v1', data: '2026-12-30', vendidaEm: '2026-12-30T11:40:00.000Z', totalCentavos: 25500, pixCentavos: 25500, dinheiroCentavos: 0, cartaoCentavos: 0, itens: [], minha: true, vendidoPor: 'Rui', anulacao: null, ...mais,
});
const OPCOES = {
  produtos: [{ id: 'p1', nome: 'Tomate italiano', unidades: [{ produtoUnidadeId: 'pu1', unidadeId: 'u1', nome: 'Caixa', conteudo: null, aceitaFracao: false }] }],
  unidades: [{ id: 'u1', nome: 'Caixa', aceitaFracao: false }, { id: 'u2', nome: 'Kg', aceitaFracao: true }], fornecedores: [],
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const semRede = () => {
  throw new TypeError('sem rede');
};
let papel: string;
let vendas: VendaNaPedra[];
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  papel = 'admin';
  vendas = [];
  const lista = (): VendasDoDia => ({ hoje: '2026-12-30', data: '2026-12-30', totais: { totalCentavos: 200000, pixCentavos: 120000, dinheiroCentavos: 80000, cartaoCentavos: 0 }, vendas });
  api = {
    'GET /api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel } }),
    'GET /api/vendas-pedra': () => ok(lista()),
    'GET /api/vendas-pedra?data=2026-12-30': () => ok(lista()),
    'GET /api/coleta/opcoes': () => ok(OPCOES),
    'GET /api/receber': () => ok({ clientes: [] }),
    'POST /api/vendas-pedra': () => ok({ venda: gravada(), repetido: false }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  const { rerender } = render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
  // Troca de tela sem perder a memória, como no app.
  return (outro: React.ReactNode, caminho: string) => {
    window.history.replaceState(null, '', caminho);
    rerender(<Area key={caminho}>{outro}</Area>);
  };
}
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const enviados = () => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'POST').map(([, opcoes]) => JSON.parse(opcoes!.body as string));
const tocar = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const forma = (nome: string) => tocar(`${nome}: pôr o que falta`);
const campo = (nome: string) => screen.getByLabelText(nome) as HTMLInputElement;
const digitar = (nome: string, value: string) => fireEvent.change(campo(nome), { target: { value } });
const TOTAL = 'Total da venda, em R$';
const valores = () => ['Pix', 'Dinheiro', 'Cartão'].map((nome) => campo(`${nome}, em R$`).value);

const item = (quantidade: number, precoCentavos: number, nome = 'Tomate'): ItemDaVenda => ({ chave: `${nome}${quantidade}`, nome, unidade: 'Kg', conteudo: null, quantidade, precoCentavos, unidadeId: 'u2' });
const venda = (mais: Partial<VendaAberta>): VendaAberta => ({ ...VENDA_VAZIA, ...mais });

test('o toque na forma: o que falta, o total inteiro que troca de lugar e quando nada muda', () => {
  const c = (pix: number, dinheiro: number, cartao: number) => ({ pix, dinheiro, cartao });
  expect(tocarNaForma(25500, c(0, 0, 0), 'pix')).toEqual(c(25500, 0, 0));
  expect(tocarNaForma(25500, c(25500, 10000, 0), 'pix')).toEqual(c(15500, 10000, 0));
  expect(tocarNaForma(25501, c(0, 10000, 1), 'pix')).toEqual(c(15500, 10000, 1));
  expect(tocarNaForma(25500, c(25500, 0, 0), 'cartao')).toEqual(c(0, 0, 25500));
  expect(tocarNaForma(25500, c(15500, 10000, 0), 'cartao')).toBeNull();
  expect(tocarNaForma(25500, c(30000, 0, 0), 'cartao')).toBeNull();
});

test('a conta: total vazio vale a soma, itens arredondam um a um, e só vai o modo aberto', () => {
  const formas = { total: { pix: '100', dinheiro: '0,5', cartao: '' }, itens: { pix: '1,50', dinheiro: '', cartao: '' } };
  expect(contaDaVenda(venda({ formas }))).toMatchObject({ total: null, recebido: 10050, falta: 0 });
  expect(contaDaVenda(venda({ formas, total: '90' }))).toMatchObject({ total: 9000, falta: -1050 });
  expect(contaDaVenda(venda({ formas, total: '1.500' }))).toMatchObject({ total: null, erroDoTotal: expect.stringContaining('Use só números') });
  const itens = [item(0.335, 150), item(0.335, 150), item(0.335, 150)];
  expect([totalDosItens(itens), totalDosItens([item(1.005, 100)])]).toEqual([150, 101]);
  expect(corpoDaVenda(venda({ formas, total: '100,50', itens }))).toEqual({ pixCentavos: 10000, dinheiroCentavos: 50 });
  expect(corpoDaVenda(venda({ modo: 'itens', formas, itens: [item(2, 75)] }))).toEqual({ pixCentavos: 150, itens: [{ quantidade: 2, precoCentavos: 75, nome: 'Tomate', unidadeId: 'u2' }] });
});

test('a venda repetida: a única tentada é a mesma até com o produto renomeado; com outra tentativa, valem os valores e, se empatam, o nome', () => {
  const daTela = venda({ modo: 'itens', formas: { ...VENDA_VAZIA.formas, itens: { pix: '4', dinheiro: '', cartao: '' } }, itens: [item(1, 100, 'Tomate'), item(3, 100, 'Alface')] });
  const itens = [...daTela.itens].reverse().map(({ nome, unidade, conteudo, quantidade, precoCentavos }) => ({ produtoUnidadeId: null, unidadeId: 'u2', aceitaFracao: true, nome, unidade, conteudo, quantidade, precoCentavos, totalCentavos: 0 }));
  const renomeados = itens.map((um) => ({ ...um, nome: `${um.nome} novo` }));
  const tentadas = (...outras: VendaAberta[]) => ({ ...daTela, envio: { id: 'x', desde: 0, direto: true, corpos: [...outras, daTela].map((uma) => JSON.stringify(corpoDaVenda(uma))) } });
  expect(mesmaVenda(gravada({ pixCentavos: 400, itens: renomeados }), tentadas())).toBe(true);
  const outroValor = tentadas(venda({ formas: { ...VENDA_VAZIA.formas, total: { pix: '5', dinheiro: '', cartao: '' } } }));
  expect(mesmaVenda(gravada({ pixCentavos: 400, itens: renomeados }), outroValor)).toBe(true);
  expect(mesmaVenda(gravada({ pixCentavos: 500, itens: [] }), outroValor)).toBe(false);
  expect(mesmaVenda(gravada({ pixCentavos: 400, itens: itens.slice(1) }), outroValor)).toBe(false);
  const outroProduto = tentadas({ ...daTela, itens: [item(1, 100, 'Jiló'), item(3, 100, 'Alface')] });
  expect(mesmaVenda(gravada({ pixCentavos: 400, itens }), outroProduto)).toBe(true);
  expect(mesmaVenda(gravada({ pixCentavos: 400, itens: renomeados }), outroProduto)).toBe(false);
});

test('a hora do primeiro toque só vale para a mesma venda: a digitada depois, com o mesmo id, vai com a hora dela', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-31T02:50:00Z') });
  abrir(<Venda />, PEDRA);
  await screen.findByLabelText(TOTAL);
  api['POST /api/vendas-pedra'] = semRede;
  const salvar = async (vezes: number) => {
    tocar('Salvar e nova venda');
    await waitFor(() => expect(enviados()).toHaveLength(vezes));
    await screen.findByText(/^Este aparelho não conseguiu guardar a venda/);
  };
  digitar('Pix, em R$', '255');
  await salvar(1);
  vi.setSystemTime(Date.now() + 60_000);
  await salvar(2);
  vi.setSystemTime(Date.now() + 9 * 3_600_000);
  digitar('Pix, em R$', '90');
  await salvar(3);
  vi.setSystemTime(Date.now() + 5000);
  await salvar(4);
  expect(enviados().map(({ pixCentavos, haSegundos }) => [pixCentavos, haSegundos])).toEqual([[25500, 0], [25500, 60], [9000, 0], [9000, 5]]);
  expect(new Set(enviados().map(({ id }) => id)).size).toBe(1);
});

test('só o total: total, Pix e "Salvar e nova venda" enviam uma venda, e a tela fica pronta para a próxima', async () => {
  abrir(<Venda />, PEDRA);
  await waitFor(() => expect(campo(TOTAL)).toHaveFocus());
  await waitFor(() => expect(texto()).toContain('Vendido na pedra hoje: R$ 2.000,00'));
  expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/mais/));
  tocar('Salvar e nova venda');
  expect(texto()).toContain('Digite quanto recebeu.');
  digitar(TOTAL, '255');
  expect(texto()).toContain('Falta R$ 255,00');
  tocar('Salvar');
  expect(texto()).toContain('O recebido não bate com o total. Falta R$ 255,00.');
  expect(campo('Pix, em R$')).toHaveFocus();
  forma('Pix');
  expect(valores()).toEqual(['255,00', '', '']);
  expect(texto()).toContain('Certo: R$ 255,00');
  expect(enviados()).toEqual([]);
  tocar('Salvar e nova venda');
  tocar('Salvar e nova venda');
  expect(await screen.findByText(/^Venda salva: R\$\s255,00\.$/)).toBeInTheDocument();
  await waitFor(() => expect(campo(TOTAL)).toHaveFocus());
  expect([campo(TOTAL).value, ...valores()]).toEqual(['', '', '', '']);
  expect(router.replace).not.toHaveBeenCalled();
  digitar('Dinheiro, em R$', '10');
  tocar('Salvar');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedra/vendas/'));
  const [um, dois, ...resto] = enviados();
  expect(um).toEqual({ id: expect.any(String), pessoaId: '1', haSegundos: 0, pixCentavos: 25500 });
  expect(dois).toEqual({ id: expect.any(String), pessoaId: '1', haSegundos: 0, dinheiroCentavos: 1000 });
  expect(dois.id).not.toBe(um.id);
  expect(resto).toEqual([]);
  expect(JSON.stringify(localStorage)).not.toContain('255');
});

test('valor que não dá para ler: só reclama ao sair do campo, e não envia', async () => {
  abrir(<Venda />, PEDRA);
  await screen.findByLabelText(TOTAL);
  digitar('Pix, em R$', '1.500');
  expect(campo('Pix, em R$')).not.toHaveAttribute('aria-invalid');
  fireEvent.blur(campo('Pix, em R$'));
  expect(texto()).toContain('Use só números e vírgula, como 75,50.');
  tocar('Salvar e nova venda');
  expect(enviados()).toEqual([]);
});

test('resposta perdida: o mesmo id, também depois de sair e voltar; com outro valor na tela, explica e troca o id', async () => {
  const ir = abrir(<Venda />, PEDRA);
  await screen.findByLabelText(TOTAL);
  digitar(TOTAL, '255');
  forma('Pix');
  api['POST /api/vendas-pedra'] = semRede;
  tocar('Salvar e nova venda');
  expect(await screen.findByText('Este aparelho não conseguiu guardar a venda, e não há internet. Não feche esta tela e tente de novo.')).toBeInTheDocument();
  ir(<ListaDeVendas />, '/equipe/pedra/vendas/');
  await screen.findByText('Nenhuma venda neste dia.');
  ir(<Venda />, PEDRA);
  await waitFor(() => expect(campo(TOTAL)).toHaveValue('255,00'));
  digitar(TOTAL, '90');
  forma('Pix');
  api['POST /api/vendas-pedra'] = () => ok({ venda: gravada(), repetido: true });
  tocar('Salvar e nova venda');
  expect(await screen.findByText(/^A venda de R\$\s255,00 já estava salva\. Se esta é outra venda, salve de novo\./)).toBeInTheDocument();
  expect([campo(TOTAL).value, ...valores()]).toEqual(['90,00', '90,00', '', '']);
  api['POST /api/vendas-pedra'] = () => ok({ venda: gravada({ totalCentavos: 9000, pixCentavos: 9000 }), repetido: false });
  tocar('Salvar e nova venda');
  expect(await screen.findByText(/^Venda salva: R\$\s90,00\.$/)).toBeInTheDocument();
  const ids = enviados().map(({ id }) => id);
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[0]);
});

test('com itens: adiciona pela outra tela, a soma vem deles, "Tirar" tira um, e trocar de modo mantém o digitado', async () => {
  const ir = abrir(<Venda />, PEDRA);
  await screen.findByLabelText(TOTAL);
  digitar(TOTAL, '80');
  fireEvent.click(screen.getByRole('radio', { name: 'Com itens' }));
  tocar('Salvar');
  expect(texto()).toContain('Adicione ao menos um produto.');
  for (const [quantidade, preco] of [['3', '75'], ['10', '3']]) {
    ir(<AdicionarProduto />, `/equipe/pedra/produto/?${quantidade}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Tomate italiano, Caixa' }));
    digitar('Quantidade de Tomate italiano, Caixa', quantidade);
    tocar('Adicionar');
    expect(texto()).toContain('Digite o preço.');
    digitar('Preço de 1 Caixa, em R$', preco);
    tocar('Adicionar');
    tocar('Adicionar');
    expect(router.replace).toHaveBeenLastCalledWith(PEDRA);
    ir(<Venda />, `${PEDRA}?${quantidade}`);
    await waitFor(() => expect(screen.getByRole('link', { name: '+ Adicionar produto' })).toHaveFocus());
  }
  expect(router.replace).toHaveBeenCalledTimes(2);
  expect(texto()).toContain('3 x R$ 75,00 = R$ 225,00');
  expect(texto()).toContain('Total R$ 255,00');
  fireEvent.click(screen.getByRole('radio', { name: 'Só o total' }));
  expect(campo(TOTAL)).toHaveValue('80');
  expect(texto()).toContain('Os 2 produtos de “Com itens” não entram nesta venda.');
  fireEvent.click(screen.getByRole('radio', { name: 'Com itens' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Tirar Tomate italiano, Caixa' })[1]);
  expect(texto()).toContain('Total R$ 225,00');
  forma('Cartão');
  tocar('Salvar e nova venda');
  await waitFor(() => expect(enviados()).toEqual([{ id: expect.any(String), pessoaId: '1', haSegundos: 0, cartaoCentavos: 22500, itens: [{ produtoUnidadeId: 'pu1', quantidade: 3, precoCentavos: 7500 }] }]));
});

test('trocar a unidade ou o produto limpa o preço e a quantidade', async () => {
  abrir(<AdicionarProduto />, '/equipe/pedra/produto/');
  fireEvent.change(await screen.findByLabelText('Buscar produto'), { target: { value: 'Jiló' } });
  tocar('Escrever o nome');
  fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'u2' } });
  digitar('Quantidade de Jiló, Kg', '2,5');
  digitar('Preço de 1 Kg, em R$', '4');
  expect(texto()).toContain('Total R$ 10,00');
  fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'u1' } });
  expect([campo('Preço de 1 Caixa, em R$').value, campo('Quantidade de Jiló, Caixa').value]).toEqual(['', '']);
});

test('Vendas do dia: o admin vê quem vendeu e anula; o funcionário, só as dele, sem dia nem "Anular"', async () => {
  vendas = [
    gravada({ pixCentavos: 15500, dinheiroCentavos: 10000, itens: [{ produtoUnidadeId: 'pu1', unidadeId: null, aceitaFracao: false, nome: 'Tomate italiano', unidade: 'Caixa', conteudo: null, quantidade: 3, precoCentavos: 7500, totalCentavos: 22500 }] }),
    gravada({ id: 'v2', totalCentavos: 9000, anulacao: { motivo: 'Valor errado', em: '2026-12-30T12:00:00.000Z', por: 'Tio' } }),
  ];
  abrir(<ListaDeVendas />, '/equipe/pedra/vendas/');
  expect(await screen.findByRole('link', { name: /^Anular venda/ })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/pedra\/anular\/?\?venda=v1&data=2026-12-30$/));
  expect(texto()).toContain('Total R$ 2.000,00Pix R$ 1.200,00Dinheiro R$ 800,00Cartão R$ 0,00');
  expect(texto()).toContain('R$ 255,0008:40, RuiPix R$ 155,00Dinheiro R$ 100,003 Caixa de Tomate italiano, a R$ 75,00CorrigirAnular');
  expect(texto()).toContain('Anulada: Valor errado');
  cleanup();
  papel = 'funcionario';
  vendas = [gravada({ vendidoPor: undefined })];
  abrir(<ListaDeVendas />, '/equipe/pedra/vendas/');
  await screen.findByText('Só o total');
  expect(texto()).toContain('Suas vendas de hoje');
  expect(screen.queryByLabelText('Dia')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /^(Anular|Corrigir)/ })).not.toBeInTheDocument();
});

test('Vendas do dia: um dia que ainda não chegou volta para hoje, e não diz que o sistema caiu', async () => {
  const recusado = vi.fn(() => resposta({ success: false, error: { code: 'DATA_INVALIDA', message: 'Escolha até hoje.', field: 'data' } }, 400));
  api['GET /api/vendas-pedra?data=2026-12-31'] = recusado;
  abrir(<ListaDeVendas />, '/equipe/pedra/vendas/');
  await waitFor(() => expect(campo('Dia').value).toBe('2026-12-30'));
  digitar('Dia', '2026-12-31');
  await waitFor(() => expect(recusado).toHaveBeenCalled());
  await waitFor(() => expect(campo('Dia').value).toBe('2026-12-30'));
  expect(texto()).toContain('Total R$ 2.000,00');
  expect(texto()).not.toContain('fora do ar');
});

test('Envios sem conseguir ler o aparelho: avisa, em vez de ficar em branco ou dizer que tudo foi enviado', async () => {
  abrir(<Envios />, '/equipe/envios/');
  expect(await screen.findByText(/^Não foi possível ver os envios guardados neste aparelho/, undefined, { timeout: 5000 })).toBeInTheDocument();
  expect(texto()).not.toContain('Tudo enviado');
});

test('anular exige motivo e volta à lista; a já anulada só avisa', async () => {
  vendas = [gravada(), gravada({ id: 'v2', anulacao: { motivo: 'Valor errado', em: '2026-12-30T12:00:00.000Z' } })];
  api['POST /api/vendas-pedra/v1/anular'] = () => ok({ venda: gravada() });
  const ir = abrir(<AnularVenda />, '/equipe/pedra/anular/?venda=v2&data=2026-12-30');
  expect(await screen.findByText('Esta venda já foi anulada.')).toBeInTheDocument();
  ir(<AnularVenda />, '/equipe/pedra/anular/?venda=v1&data=2026-12-30');
  fireEvent.click(await screen.findByRole('button', { name: 'Anular venda' }));
  expect(screen.getByText('Escolha o motivo.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Lançada duas vezes' }));
  tocar('Anular venda');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedra/vendas/'));
  expect(enviados()).toEqual([{ motivo: 'Lançada duas vezes' }]);
});

test('o funcionário chega por Receber e volta para lá; o admin não tem o botão', async () => {
  papel = 'funcionario';
  const ir = abrir(<ListaAReceber />, '/equipe/receber/');
  expect(await screen.findByRole('link', { name: 'Venda na pedra' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/pedra/));
  ir(<Venda />, PEDRA);
  expect(await screen.findByRole('link', { name: 'Voltar' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/receber/));
  await waitFor(() => expect(texto()).toContain('Você vendeu hoje: R$ 2.000,00'));
  cleanup();
  papel = 'admin';
  abrir(<ListaAReceber />, '/equipe/receber/');
  await screen.findByRole('link', { name: 'Ver recebidos' });
  expect(screen.queryByRole('link', { name: 'Venda na pedra' })).not.toBeInTheDocument();
});

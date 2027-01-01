// @vitest-environment jsdom
// Corrigir coleta, venda na pedra e perda (RN68), dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { LancamentoDaColeta, Perda, VendaNaPedra } from '@/types/api';
import AnularLancamento from './coleta/anular/AnularLancamento';
import CorrigirLancamento from './coleta/corrigir/CorrigirLancamento';
import LancarColeta from './coleta/lancar/LancarColeta';
import CorrigirPerda from './mais/perdas/corrigir/CorrigirPerda';
import ListaDePerdas from './mais/perdas/ListaDePerdas';
import CorrigirVenda from './pedra/corrigir/CorrigirVenda';
import ProdutoDaCorrecao from './pedra/corrigir/produto/ProdutoDaCorrecao';
import Venda from './pedra/VendaNaPedra';
import ListaDeVendas from './pedra/vendas/ListaDeVendas';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const DIA = '2026-12-29';
const lancamento = (mais: Partial<LancamentoDaColeta> = {}): LancamentoDaColeta => ({
  id: 'a', fornecedor: 'João', fornecedorId: 'joao', quantidade: 10, lancadoEm: '2026-12-29T11:40:00Z', meu: true, motivoAnulacao: null, ...mais,
});
const venda = (mais: Partial<VendaNaPedra> = {}): VendaNaPedra => ({
  id: 'v1', data: DIA, vendidaEm: '2026-12-29T11:40:00Z', totalCentavos: 22500, pixCentavos: 12500, dinheiroCentavos: 10000, cartaoCentavos: 0, minha: false, vendidoPor: 'Rui', anulacao: null,
  itens: [{ produtoUnidadeId: 'sumiu', unidadeId: null, aceitaFracao: false, nome: 'Tomate', unidade: 'Caixa', conteudo: null, quantidade: 3, precoCentavos: 7500, totalCentavos: 22500 }], ...mais,
});
const perda = (mais: Partial<Perda> = {}): Perda => ({
  id: 'p1', produtoUnidadeId: null, unidadeId: 'velha', aceitaFracao: true, nome: 'Jiló', unidade: 'Balde', conteudo: null, quantidade: 2.5, motivo: 'Geada', lancadoEm: '2026-12-29T11:40:00Z', lancadoPor: 'Tio', anulacao: null, ...mais,
});
// O produto, a unidade e o João saíram das opções.
const OPCOES = {
  produtos: [{ id: 'p', nome: 'Couve', unidades: [{ produtoUnidadeId: 'couve', nome: 'Molho', conteudo: null, aceitaFracao: false }] }],
  unidades: [{ id: 'kg', nome: 'Kg', aceitaFracao: true }], fornecedores: [{ id: 'maria', nome: 'Maria' }],
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string) => () => resposta({ success: false, error: { code, message } }, status);
const semRede = () => {
  throw new TypeError('sem rede');
};
let papel: string;
let lancamentos: LancamentoDaColeta[];
let daLinha: object;
let vendas: VendaNaPedra[];
let perdas: Perda[];
let corrigir: (dados: Record<string, unknown>) => Response;
const enviados: [string, Record<string, unknown>][] = [];

beforeEach(() => {
  [papel, lancamentos, vendas, perdas] = ['admin', [lancamento()], [venda()], [perda()]];
  enviados.length = 0;
  daLinha = {};
  const linha = () => ({ tipo: 'produto', id: 'tomate', nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', unidadeId: 'caixa', aceitaFracao: false, coletado: 10, lancamentos, ...daLinha });
  const totais = { totalCentavos: 0, pixCentavos: 0, dinheiroCentavos: 0, cartaoCentavos: 0 };
  const ler: Record<string, () => unknown> = {
    '/api/sessao': () => ({ usuario: { id: 'eu', nome: 'Tio', papel } }),
    '/api/coleta/opcoes': () => OPCOES,
    '/api/coleta': () => ({ hoje: '2026-12-30', ontem: DIA, data: DIA, linhas: [linha()], aBuscar: [] }),
    '/api/vendas-pedra': () => ({ hoje: '2026-12-30', data: DIA, totais, vendas }),
    '/api/perdas': () => ({ hoje: '2026-12-30', perdas, temMais: false }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method, body }: RequestInit) => {
    const { pathname } = new URL(url, 'http://localhost');
    if (method === 'GET') return ok(ler[pathname]());
    const dados = JSON.parse(body as string);
    enviados.push([pathname, dados]);
    return corrigir(dados);
  }));
});
afterEach(() => {
  cleanup();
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
const campo = (nome: string | RegExp) => screen.getByLabelText<HTMLInputElement>(nome);
const digitar = (nome: string | RegExp, value: string) => fireEvent.change(campo(nome), { target: { value } });
const tocar = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const salvar = () => tocar('Salvar correção');
const id = expect.stringMatching(/^[\da-f-]{36}$/);
const COLETA = `/equipe/coleta/corrigir/?lancamento=a&data=${DIA}`;
const PEDRA = `/equipe/pedra/corrigir/?venda=v1&data=${DIA}`;
const PERDA = '/equipe/mais/perdas/corrigir/?id=p1';
const gravado = (mais: object = {}) => ({ ...lancamento({ id: 'novo', quantidade: 12 }), nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', ...mais });

test('coleta: vem preenchida, também com o produto e o fornecedor desativados, salva sem hora nem preço e volta ao mesmo dia', async () => {
  corrigir = () => ok({ lancamento: gravado(), repetido: false });
  abrir(<CorrigirLancamento />, COLETA);
  expect(await screen.findByText('Era: 10 Caixa de Tomate, de João, 08:40, você')).toBeInTheDocument();
  expect(texto()).toContain('O dia e a hora continuam os mesmos.');
  expect(texto()).toContain('Se mudar o fornecedor ou o produto, ponha o preço de novo em Preços da compra.');
  expect(screen.queryByLabelText(/^Preço/)).toBeNull();
  expect(screen.getByRole('radio', { name: 'João' })).toBeChecked();
  expect(campo(/^Quantidade de/)).toHaveValue('10');
  digitar(/^Quantidade de/, '12');
  salvar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/equipe/coleta/lancar/?id=novo&data=${DIA}`));
  expect(enviados).toEqual([['/api/coleta/lancamentos/a/corrigir', { id, pessoaId: 'eu', fornecedorId: 'joao', quantidade: 12, produtoUnidadeId: 'tomate' }]]);
});

test('coleta: trocar e voltar atrás acha o desativado; a cópia antiga, sem o id do fornecedor, casa pelo nome', async () => {
  lancamentos = [lancamento({ fornecedor: 'Maria', fornecedorId: undefined })];
  papel = 'funcionario';
  corrigir = recusa(400, 'NADA_MUDOU', 'Nada mudou. Mude o que está errado e salve.');
  abrir(<CorrigirLancamento />, COLETA);
  fireEvent.click(await screen.findByRole('button', { name: 'Trocar produto' }));
  tocar('Tomate, Caixa (20 kg)');
  expect(screen.getByRole('radio', { name: 'Maria' })).toBeChecked();
  expect(texto()).not.toContain('Preços da compra');
  digitar(/^Quantidade de/, '10');
  salvar();
  expect(await screen.findByText('Nada mudou. Mude o que está errado e salve.')).toBeInTheDocument();
  expect(enviados[0][1]).toMatchObject({ fornecedorId: 'maria', produtoUnidadeId: 'tomate' });
  expect(router.replace).not.toHaveBeenCalled();
  // O aviso sai assim que algo muda.
  digitar(/^Quantidade de/, '12');
  expect(screen.queryByText('Nada mudou. Mude o que está errado e salve.')).toBeNull();
});

test('coleta: a linha junta "Jiló" e "jilo", e corrigir e anular usam o nome do próprio lançamento', async () => {
  daLinha = { tipo: 'escrito', id: 'a', nome: 'jilo', conteudo: null };
  lancamentos = [lancamento({ nome: 'Jiló', unidade: 'Caixa', conteudo: null }), lancamento({ id: 'b', nome: 'jilo', unidade: 'Caixa', conteudo: null, quantidade: 4 })];
  corrigir = () => ok({ lancamento: gravado({ nome: 'Jiló', conteudo: null }), repetido: false });
  const ir = abrir(<AnularLancamento />, `/equipe/coleta/anular/?lancamento=a&data=${DIA}`);
  expect(await screen.findByRole('heading', { level: 2, name: 'Jiló, Caixa' })).toBeInTheDocument();
  ir(<CorrigirLancamento />, COLETA);
  expect(await screen.findByText('Era: 10 Caixa de Jiló, de João, 08:40, você')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Jiló, Caixa' })).toBeInTheDocument();
  digitar(/^Quantidade de/, '12');
  salvar();
  await waitFor(() => expect(enviados).toEqual([['/api/coleta/lancamentos/a/corrigir', { id, pessoaId: 'eu', fornecedorId: 'joao', quantidade: 12, nome: 'Jiló', unidadeId: 'caixa' }]]));
});

test('depois de corrigir, Lançar espera a lista nova e abre no produto que ficou', async () => {
  const ir = abrir(<ListaDePerdas />, '/equipe/mais/perdas/');
  await screen.findByText(/^Jiló/);
  ir(<CorrigirLancamento />, COLETA);
  await screen.findByText(/^Era:/);
  lancamentos = [lancamento({ motivoAnulacao: 'Corrigido' }), lancamento({ id: 'novo', quantidade: 12 })];
  ir(<LancarColeta />, `/equipe/coleta/lancar/?id=novo&data=${DIA}`);
  expect(await screen.findByRole('link', { name: 'Corrigir 12 de João, 08:40, você' })).toBeInTheDocument();
  expect(texto()).toContain('Anulado: Corrigido');
});

test('resposta perdida: avisa que pode ter sido salvo, repete com o mesmo id, também ao sair e voltar, e diz o que ficou se mudou algo', async () => {
  corrigir = semRede;
  const ir = abrir(<CorrigirLancamento />, COLETA);
  await screen.findByText(/^Era:/);
  digitar(/^Quantidade de/, '12');
  salvar();
  expect(await screen.findByText('Sem resposta do sistema. A correção pode ter sido salva. Tente de novo: não vai corrigir duas vezes.')).toBeInTheDocument();
  ir(<ListaDePerdas />, '/equipe/mais/perdas/');
  await screen.findByText(/^Jiló/);
  ir(<CorrigirLancamento />, `${COLETA}&`);
  await screen.findByText(/^Era:/);
  digitar(/^Quantidade de/, '13');
  corrigir = () => ok({ lancamento: gravado(), repetido: true });
  salvar();
  expect(await screen.findByText('A primeira correção já tinha chegado, e o que você mudou depois não foi gravado. Ficou: 12 Caixa de Tomate, de João. Se estiver errado, toque em Corrigir.')).toBeInTheDocument();
  expect(enviados).toHaveLength(2);
  expect(enviados[1][1].id).toBe(enviados[0][1].id);
});

test('já anulado, antigo, de outra pessoa e o que não existe não abrem o formulário', async () => {
  papel = 'funcionario';
  for (const [dados, aviso] of [
    [{ motivoAnulacao: 'Corrigido' }, 'Este lançamento já foi anulado ou corrigido.'], [{ meu: false }, 'Só quem lançou ou o dono pode corrigir.'],
    [{ fornecedor: null, fornecedorId: null }, 'Este lançamento é antigo. Anule e lance de novo.'], [{ id: 'outro' }, 'Lançamento não encontrado.'],
  ] as const) {
    lancamentos = [lancamento(dados)];
    abrir(<CorrigirLancamento />, COLETA);
    expect(await screen.findByText(aviso)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar correção' })).toBeNull();
    cleanup();
    localStorage.clear();
  }
  papel = 'admin';
  vendas = [venda({ anulacao: { motivo: 'Corrigido', em: '2026-12-29T12:00:00Z' } })];
  abrir(<CorrigirVenda />, PEDRA);
  expect(await screen.findByText('Esta venda já foi anulada ou corrigida.')).toBeInTheDocument();
  cleanup();
  perdas = [perda({ anulacao: { motivo: 'Corrigido', em: '2026-12-29T12:00:00Z', por: 'Tio' } })];
  abrir(<CorrigirPerda />, PERDA);
  expect(await screen.findByText('Esta perda já foi anulada ou corrigida.')).toBeInTheDocument();
});

test('o botão Corrigir só aparece para quem pode: o funcionário, no próprio; o antigo, só Anular; na pedra, só o admin', async () => {
  papel = 'funcionario';
  lancamentos = [lancamento(), lancamento({ id: 'b', quantidade: 4, meu: false }), lancamento({ id: 'c', quantidade: 7, fornecedor: null, fornecedorId: null })];
  const ir = abrir(<LancarColeta />, `/equipe/coleta/lancar/?id=a&data=${DIA}`);
  const links = async (nome: RegExp) => (await screen.findAllByRole('link', { name: nome })).map((a) => a.getAttribute('aria-label'));
  expect(await links(/^(Corrigir|Anular) /)).toEqual(['Corrigir 10 de João, 08:40, você', 'Anular 10 de João, 08:40, você', 'Anular 7 sem fornecedor, 08:40, você']);
  ir(<ListaDeVendas />, '/equipe/pedra/vendas/');
  await screen.findByText(/^3 Caixa de Tomate/);
  expect(screen.queryByRole('link', { name: /^Corrigir/ })).toBeNull();
  for (const [Tela, endereco] of [[CorrigirVenda, PEDRA], [CorrigirPerda, PERDA]] as const) {
    cleanup();
    abrir(<Tela />, endereco);
    await waitFor(() => expect(router.replace).toHaveBeenLastCalledWith('/equipe/hoje/'));
    expect(screen.queryByText(/^Era:/)).toBeNull();
    router.replace.mockClear();
  }
});

test('pedra: adicionar produto volta sem perder o mudado, e a venda em andamento fica como estava', async () => {
  const ir = abrir(<Venda />, '/equipe/pedra/');
  await screen.findByLabelText('Total da venda, em R$');
  digitar('Total da venda, em R$', '80');
  digitar('Cartão, em R$', '33');
  ir(<CorrigirVenda />, PEDRA);
  expect((await screen.findByText(/^Era:/)).textContent!.replaceAll('\u00a0', ' ')).toBe('Era: R$ 225,00, 29/12, 08:40, Rui');
  expect(screen.getByRole('radio', { name: 'Com itens' })).toBeChecked();
  const formas = () => ['Pix', 'Dinheiro', 'Cartão'].map((nome) => campo(`${nome}, em R$`).value);
  expect(formas()).toEqual(['125,00', '100,00', '']);
  digitar('Cartão, em R$', '8');
  const adicionar = screen.getByRole('link', { name: '+ Adicionar produto' }).getAttribute('href')!;
  expect(adicionar).toMatch(/^\/equipe\/pedra\/corrigir\/produto\/?\?venda=v1&data=2026-12-29$/);
  ir(<ProdutoDaCorrecao />, `/equipe/pedra/corrigir/produto/?venda=v1&data=${DIA}`);
  // "Voltar" da moldura também leva à correção.
  fireEvent.click(await screen.findByRole('link', { name: 'Voltar' }));
  expect(router.push).toHaveBeenCalledWith(`/equipe/pedra/corrigir/?id=v1&data=${DIA}`);
  fireEvent.click(await screen.findByRole('button', { name: 'Couve, Molho' }));
  digitar(/^Quantidade de/, '4');
  digitar('Preço de 1 Molho, em R$', '2');
  tocar('Adicionar');
  expect(router.replace).toHaveBeenLastCalledWith(PEDRA);
  ir(<CorrigirVenda />, `/equipe/pedra/corrigir/?id=v1&data=${DIA}`);
  await screen.findByText(/^Era:/);
  expect(formas()).toEqual(['125,00', '100,00', '8']);
  expect(texto()).toContain('Total R$ 233,00');
  corrigir = () => ok({ venda: venda({ id: 'nova' }), repetido: false });
  salvar();
  await waitFor(() => expect(router.replace).toHaveBeenLastCalledWith('/equipe/pedra/vendas/'));
  expect(enviados).toEqual([['/api/vendas-pedra/v1/corrigir', {
    id, pessoaId: 'eu', pixCentavos: 12500, dinheiroCentavos: 10000, cartaoCentavos: 800,
    itens: [{ quantidade: 3, precoCentavos: 7500, produtoUnidadeId: 'sumiu' }, { quantidade: 4, precoCentavos: 200, produtoUnidadeId: 'couve' }],
  }]]);
  ir(<ListaDeVendas />, '/equipe/pedra/vendas/');
  await waitFor(() => expect(campo('Dia').value).toBe(DIA));
  expect(screen.getByText('Venda corrigida.')).toBeInTheDocument();
  ir(<Venda />, '/equipe/pedra/?');
  expect(await screen.findByLabelText('Total da venda, em R$')).toHaveValue('80');
  expect(formas()).toEqual(['', '', '33']);
});

test('pedra: só o total troca para itens com o recebido no lugar; "Corrigir" na lista começa do gravado, e não do abandonado', async () => {
  vendas = [venda({ itens: [] })];
  const ir = abrir(<CorrigirVenda />, PEDRA);
  expect(await screen.findByLabelText('Total da venda, em R$')).toHaveValue('225,00');
  digitar('Pix, em R$', '1');
  fireEvent.click(screen.getByRole('radio', { name: 'Com itens' }));
  expect(campo('Pix, em R$')).toHaveValue('125,00');
  ir(<ListaDeVendas />, '/equipe/pedra/vendas/');
  const link = await screen.findByRole('link', { name: /^Corrigir venda de/ });
  link.addEventListener('click', (event) => event.preventDefault());
  fireEvent.click(link);
  ir(<CorrigirVenda />, `${PEDRA}&`);
  expect(await screen.findByLabelText('Total da venda, em R$')).toHaveValue('225,00');
  expect(campo('Pix, em R$')).toHaveValue('125,00');
  cleanup();
  abrir(<ProdutoDaCorrecao />, `/equipe/pedra/corrigir/produto/?venda=v1&data=${DIA}`);
  expect(await screen.findByRole('link', { name: 'Voltar à correção' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/pedra\/corrigir\/?\?venda=v1/));
});

test('perda: vem com o motivo escrito e o manda de volta; a recusa de quem chegou antes fica à vista; sem motivo, ele sai', async () => {
  const ir = abrir(<ListaDePerdas />, '/equipe/mais/perdas/');
  expect(await screen.findByRole('link', { name: 'Corrigir 2,5 Balde de Jiló, 08:40' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/mais\/perdas\/corrigir\/?\?id=p1$/));
  ir(<CorrigirPerda />, PERDA);
  expect(await screen.findByText('Era: 2,5 Balde de Jiló, Geada, 29/12, 08:40, Tio')).toBeInTheDocument();
  expect(campo(/^Quantidade de/)).toHaveValue('2,5');
  expect(campo('Escreva o motivo')).toHaveValue('Geada');
  digitar(/^Quantidade de/, '3,5');
  corrigir = recusa(409, 'JA_ANULADO', 'Esta perda já foi anulada ou corrigida. Confira na lista.');
  salvar();
  expect(await screen.findByText('Esta perda já foi anulada ou corrigida. Confira na lista.')).toBeInTheDocument();
  expect(enviados[0][1]).toEqual({ id, quantidade: 3.5, motivo: 'Geada', nome: 'Jiló', unidadeId: 'velha' });
  fireEvent.click(screen.getByRole('radio', { name: 'Outro motivo' }));
  corrigir = () => ok({ perda: perda({ id: 'nova', quantidade: 3.5, motivo: null }), repetido: false });
  salvar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/mais/perdas/'));
  expect(enviados[1]).toEqual(['/api/perdas/p1/corrigir', { id, quantidade: 3.5, nome: 'Jiló', unidadeId: 'velha' }]);
});

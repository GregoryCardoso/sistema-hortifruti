// @vitest-environment jsdom
// O catálogo dentro da moldura, com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Conta from '@/app/(dentro)/conta/Conta';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { abrirDoZero } from '@/lib/navegar';
import type { ProdutoDoCatalogo } from '@/types/api';
import Catalogo from './Catalogo';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => window.location.pathname }));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const ANA = { id: 'a', nome: 'Ana', papel: 'cliente' };
const BIA = { id: 'b', nome: 'Bia', papel: 'cliente' };
const unidade = (nome: string, precoCentavos: number | null, conteudo: string | null = null) => ({
  produtoUnidadeId: nome, nome, conteudo, aceitaFracao: nome === 'Kg', precoCentavos,
});
const produto = (nome: string, categoria: string | null, unidades = [unidade('Molho', 300)], disponivel = true): ProdutoDoCatalogo => ({
  id: nome, nome, categoria, fotoUrl: null, disponivel, unidades,
});
const PRODUTOS = [
  produto('Alface', 'Folhas'),
  produto('Rúcula', 'Folhas', [unidade('Molho', null)], false),
  produto('Tomate', 'Legumes', [unidade('Caixa', 7500, '20 kg'), unidade('Kg', 0)]),
  produto('Xícara', null),
];

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  api = { 'GET /api/sessao': () => ok({ usuario: ANA }), 'GET /api/catalogo': () => ok({ produtos: PRODUTOS }) };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const moldura = (conteudo = <Catalogo />) => <Area>{conteudo}</Area>;
function abrir(conteudo = <Catalogo />, endereco = '/cliente/catalogo/') {
  window.history.replaceState(null, '', endereco);
  return render(moldura(conteudo), { wrapper: QueryProvider });
}
const nomes = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const buscar = (value: string) => fireEvent.change(screen.getByLabelText('Buscar produto'), { target: { value } });
const escolher = (value: string) => fireEvent.change(screen.getByLabelText('Categoria'), { target: { value } });
const salvo = () => JSON.parse(localStorage.getItem('catalogo') ?? 'null');
const guardar = (usuarioId: string, produtos: unknown = PRODUTOS) =>
  localStorage.setItem('catalogo', JSON.stringify({ usuarioId, em: Date.parse('2026-12-27T18:00:00Z'), valor: produtos }));
const AVISO = 'Não foi possível atualizar. Este catálogo é de 27/12, 15:00. Preços podem ter mudado.';

test('mostra unidades, preços e "Em falta", que não tem − nem +', async () => {
  abrir();
  await screen.findByText('Tomate');
  const cartoes = within(screen.getByRole('main')).getAllByRole('listitem').map((li) => li.textContent?.replace('\u00a0', ' '));
  expect(cartoes[1]).toBe('RúculaEm faltaMolho Preço a confirmar');
  expect(cartoes[2]?.replace('\u00a0', ' ')).toBe('TomateCaixa (20 kg) R$ 75,00Kg R$ 0,00');
  expect(within(screen.getByRole('main')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(
    ['Alface, Molho', 'Tomate, Caixa', 'Tomate, Kg', 'Xícara, Molho'].flatMap((nome) => [`Diminuir ${nome}`, `Aumentar ${nome}`])
  );
  expect(within(screen.getByRole('main')).getAllByRole('link').map((a) => a.textContent)).toEqual(['Não encontrei o produto']);
});

test('busca sem acento e categoria funcionam juntas e continuam ao voltar', async () => {
  const { rerender } = abrir();
  await screen.findByText('Tomate');
  expect(within(screen.getByLabelText('Categoria')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Todas', 'Folhas', 'Legumes']);
  expect(nomes()).toContain('Xícara');
  escolher('Folhas');
  expect(nomes()).toEqual(['Alface', 'Rúcula']);
  buscar('rucu');
  expect(nomes()).toEqual(['Rúcula']);
  rerender(moldura(<p>outra</p>));
  rerender(moldura());
  expect(screen.getByLabelText('Buscar produto')).toHaveValue('rucu');
  expect(screen.getByLabelText('Categoria')).toHaveValue('Folhas');
  buscar('tomate');
  expect(screen.getByText('Nenhum produto encontrado para “tomate”.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Não encontrei o produto' })).toHaveAttribute('href', expect.stringContaining('/cliente/catalogo/escrever'));
  escolher('');
  expect(nomes()).toEqual(['Tomate']);
  buscar('folhas');
  expect(nomes()).toEqual(['Alface', 'Rúcula']);
});

test('sem produtos, e sem categoria nenhuma', async () => {
  api['GET /api/catalogo'] = () => ok({ produtos: [] });
  abrir();
  expect(await screen.findByText('Nenhum produto no catálogo.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Não encontrei o produto' })).toBeInTheDocument();
  cleanup();
  api['GET /api/catalogo'] = () => ok({ produtos: [produto('Uva', null)] });
  abrir();
  expect(await screen.findByText('Uva')).toBeInTheDocument();
  expect(screen.queryByLabelText('Categoria')).toBeNull();
});

test('sem nada salvo, a falha avisa e "Tentar de novo" recupera; com sucesso, fica no aparelho', async () => {
  api['GET /api/catalogo'] = semRede;
  abrir();
  expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();
  expect(salvo()).toBeNull();
  api['GET /api/catalogo'] = () => ok({ produtos: PRODUTOS });
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await screen.findByText('Tomate');
  expect(salvo()).toEqual({ usuarioId: 'a', em: expect.any(Number), valor: PRODUTOS });
});

test('sem atualizar, mostra o salvo com a data; tentar de novo troca pelo novo', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-05T12:00:00Z'));
  guardar('a');
  api['GET /api/catalogo'] = semRede;
  abrir();
  expect(await screen.findByText(AVISO)).toHaveAttribute('role', 'alert');
  expect(nomes()).toEqual(PRODUTOS.map((p) => p.nome));
  api['GET /api/catalogo'] = () => ok({ produtos: [produto('Uva', null)] });
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(await screen.findByText('Uva')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(salvo().valor).toHaveLength(1);
  vi.restoreAllMocks();
});

test('o que outra pessoa salvou não aparece e sai do aparelho; formato estragado é ignorado', async () => {
  api['GET /api/catalogo'] = semRede;
  api['GET /api/sessao'] = () => ok({ usuario: BIA });
  guardar('a');
  abrir();
  expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();
  expect(nomes()).toEqual([]);
  expect(salvo()).toBeNull();
  for (const ruim of [{}, [null], [{ ...PRODUTOS[0], unidades: null }], [{ ...PRODUTOS[0], unidades: [null] }], [produto('Uva', null, [unidade('Kg', 1.5)])],
    // O da 1.3a, sem `aceitaFracao`.
    [{ ...PRODUTOS[0], unidades: [{ produtoUnidadeId: 'x', nome: 'Kg', conteudo: null, precoCentavos: 1 }] }]]) {
    cleanup();
    guardar('b', ruim);
    abrir();
    expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();
  }
});

test('resposta que chega depois de sair ou de outra pessoa entrar em outra aba não fica no aparelho', async () => {
  let responder: (resposta: Response) => void = () => {};
  api['GET /api/catalogo'] = () => new Promise((resolve) => (responder = resolve));
  for (const outra of [null, BIA]) {
    abrir();
    await screen.findByText('Carregando...');
    localStorage.clear();
    if (outra) localStorage.setItem('quem-entrou', JSON.stringify({ usuario: outra, em: Date.now() }));
    await act(async () => responder(ok({ produtos: PRODUTOS })));
    await screen.findByText('Tomate');
    expect(salvo()).toBeNull();
    cleanup();
  }
});

test('"Sair" apaga o catálogo já no toque, mesmo se a resposta se perder; a sessão que acaba sozinha não apaga', async () => {
  guardar('a');
  abrir(<Conta />, '/conta/');
  const botao = await screen.findByRole('button', { name: 'Sair' });
  expect(salvo()).not.toBeNull();
  api['DELETE /api/sessao'] = semRede;
  fireEvent.click(botao);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(salvo()).toBeNull();
  // Voltou a ser salvo antes da segunda tentativa.
  guardar('a');
  api['DELETE /api/sessao'] = () => ok({ usuario: null });
  api['GET /api/sessao'] = () => ok({ usuario: null });
  fireEvent.click(botao);
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/entrar/'));
  expect(localStorage.length).toBe(0);

  cleanup();
  guardar('a');
  abrir();
  await waitFor(() => expect(fetch).toHaveBeenLastCalledWith('/api/sessao', expect.anything()));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(salvo()).not.toBeNull();
});

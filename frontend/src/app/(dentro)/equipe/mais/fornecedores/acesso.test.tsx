// @vitest-environment jsdom
// As pessoas com acesso por um fornecedor, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { Fornecedor, Pessoa } from '@/types/api';
import EditarDaEquipe from '../equipe/editar/EditarDaEquipe';
import EditarPessoaDoFornecedor from './pessoa/EditarPessoaDoFornecedor';
import NovaPessoaDoFornecedor from './pessoa-nova/NovaPessoaDoFornecedor';
import AcessoDoFornecedor from './pessoas/AcessoDoFornecedor';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const BASE = '/equipe/mais/fornecedores/';
const joao: Fornecedor = { id: 'f1', nome: 'Sítio do João', telefone: '10900000001', documento: null, observacoes: null, ativo: true, versao: 1 } as Fornecedor;
const bia: Pessoa = { id: 'p1', nome: 'Bia', telefone: '10900000002', papel: 'fornecedor', clienteId: null, fornecedorId: 'f1', ativo: true, versao: 1, temSenha: true, linkAte: null };
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));

let api: Record<string, () => Response>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  const resposta = api[`${init.method} ${url.replace('/api', '')}`];
  if (!resposta) throw new Error(`Chamada sem resposta: ${init.method} ${url}`);
  return resposta();
});
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  api = {
    'GET /sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /fornecedores/f1': () => ok({ fornecedor: joao }),
    'GET /fornecedores/f2': () => ok({ fornecedor: { ...joao, id: 'f2' } }),
    'GET /fornecedores/f1/pessoas': () => ok({ pessoas: [bia] }),
    'GET /perfis/p1': () => ok({ pessoa: bia }),
    'POST /convites': () => ok({ nome: 'Ana', telefone: '10900000001', papel: 'fornecedor', expiraEm: '2027-01-02T18:00:00.000Z', caminho: '/convite/#abc' }),
  };
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function abrir(endereco: string, conteudo: React.ReactNode) {
  window.history.replaceState(null, '', BASE + endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const link = (name: string | RegExp) => screen.findByRole('link', { name });

test('lista as pessoas, com os ids certos, e "Voltar" leva ao fornecedor', async () => {
  abrir('pessoas/?id=f1', <AcessoDoFornecedor />);
  const cartao = await link(/Bia/);
  expect(cartao).toHaveTextContent('Bia(10) 90000-0002');
  expect(cartao).not.toHaveTextContent('Fornecedor');
  expect(cartao).toHaveAttribute('href', expect.stringMatching(/\/fornecedores\/pessoa\/?\?fornecedor=f1&id=p1$/));
  expect(screen.getByText('Quem entra vê só as entregas, os preços e os recebimentos deste fornecedor.')).toBeInTheDocument();
  expect(await link('Adicionar pessoa')).toHaveAttribute('href', expect.stringMatching(/\/pessoa-nova\/?\?fornecedor=f1$/));
  fireEvent.click(await link('Voltar'));
  expect(router.push).toHaveBeenLastCalledWith(`${BASE}ver/?id=f1`);
});

test('vazio e desativado', async () => {
  api['GET /fornecedores/f1'] = () => ok({ fornecedor: { ...joao, ativo: false } });
  api['GET /fornecedores/f1/pessoas'] = () => ok({ pessoas: [] });
  abrir('pessoas/?id=f1', <AcessoDoFornecedor />);
  expect(await screen.findByText('Ninguém entra por este fornecedor. O acesso é opcional.')).toBeInTheDocument();
  expect(screen.getByText('Este fornecedor está desativado. As pessoas dele não conseguem entrar.')).toBeInTheDocument();
  expect(screen.getByText('Reative para adicionar pessoa.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Adicionar pessoa' })).toBeNull();
});

test('nova pessoa: sugere o telefone para a primeira, não pergunta o papel e envia o fornecedor', async () => {
  api['GET /fornecedores/f1/pessoas'] = () => ok({ pessoas: [] });
  abrir('pessoa-nova/?fornecedor=f1', <NovaPessoaDoFornecedor />);
  expect(await screen.findByText('Pessoa de Sítio do João')).toBeInTheDocument();
  expect(screen.getByLabelText('Telefone com DDD')).toHaveValue('(10) 90000-0001');
  expect(screen.queryByLabelText('Papel')).toBeNull();
  fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Ana' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar e gerar link' }));
  await screen.findByRole('heading', { name: 'Link de acesso de Ana' });
  const [, init] = fetchMock.mock.calls.find(([, { method }]) => method === 'POST')!;
  expect(JSON.parse(init.body as string)).toEqual({ nome: 'Ana', telefone: '(10) 90000-0001', papel: 'fornecedor', fornecedorId: 'f1' });
  expect(await link('Pronto')).toHaveAttribute('href', expect.stringMatching(/\/fornecedores\/pessoas\/?\?id=f1$/));
});

test('a pessoa abre no fornecedor dela, e não em outro nem na equipe', async () => {
  abrir('pessoa/?fornecedor=f1&id=p1', <EditarPessoaDoFornecedor />);
  await waitFor(() => expect(screen.getByLabelText('Nome')).toHaveValue('Bia'));
  expect(screen.queryByLabelText('Papel')).toBeNull();
  cleanup();
  for (const [endereco, tela] of [['pessoa/?fornecedor=f2&id=p1', <EditarPessoaDoFornecedor key="f2" />], ['../equipe/editar/?id=p1', <EditarDaEquipe key="e" />]] as const) {
    abrir(endereco, tela);
    await screen.findByText(/não encontrada/i);
    expect(screen.queryByLabelText('Nome')).toBeNull();
    cleanup();
  }
});

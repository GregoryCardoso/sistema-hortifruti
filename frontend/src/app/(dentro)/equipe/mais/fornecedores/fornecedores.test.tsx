// @vitest-environment jsdom
// Fornecedores dentro da moldura, com uma API falsa, e o aviso de CPF ou CNPJ, também em clientes.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { Cliente, Fornecedor, FornecedorDaLista } from '@/types/api';
import EditarCliente from '../clientes/editar/EditarCliente';
import PaginaNovoCliente from '../clientes/novo/page';
import EditarFornecedor from './editar/EditarFornecedor';
import ListaDeFornecedores from './ListaDeFornecedores';
import PaginaNovoFornecedor from './novo/page';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const MAIS = '/equipe/mais/';
const BASE = `${MAIS}fornecedores/`;
const DOCUMENTO = 'CPF ou CNPJ (opcional)';
const AVISO = 'Este CPF ou CNPJ parece errado. Confira. Você pode salvar assim mesmo.';
const joao: Fornecedor = { id: 'f1', nome: 'Seu João', telefone: '10900000004', documento: '529.982.247-25', ativo: true, versao: 3 };
const LISTA: FornecedorDaLista[] = [
  { id: 'f3', nome: 'Antigo', telefone: '1033334444', ativo: false, faltaPagarCentavos: 40000, semPreco: 0 },
  { id: 'f2', nome: 'Maria', telefone: null, ativo: true, faltaPagarCentavos: 0, semPreco: 0 },
  { id: 'f1', nome: 'Seu João', telefone: '10900000004', ativo: true, faltaPagarCentavos: 9000, semPreco: 2 },
];
const mercado: Cliente = { id: 'c1', nome: 'Mercado', telefone: '10900000005', documento: '123', ativo: true, versao: 1, enderecos: [] };

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const recusa = (status: number, code: string, message: string, field?: string) =>
  new Response(JSON.stringify({ success: false, error: { code, message, field } }), { status });

let api: Record<string, () => Response | Promise<Response>>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  const resposta = api[`${init.method} ${url.replace('/api', '')}`];
  if (!resposta) throw new Error(`Chamada sem resposta: ${init.method} ${url}`);
  return resposta();
});
const corpoDe = (metodo: string) => JSON.parse(fetchMock.mock.calls.filter(([, init]) => init.method === metodo).at(-1)?.[1].body as string);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  api = {
    'GET /sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /fornecedores': () => ok({ fornecedores: LISTA }),
    'GET /fornecedores/f1': () => ok({ fornecedor: joao }),
    'GET /clientes/c1': () => ok({ cliente: mercado }),
  };
  HTMLDialogElement.prototype.showModal = function abrir() {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(endereco: string, conteudo: React.ReactNode) {
  window.history.replaceState(null, '', MAIS + endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const botao = (name: string) => screen.getByRole('button', { name });
const campo = (rotulo: string) => screen.getByLabelText(rotulo);
const digitar = (rotulo: string, value: string) => fireEvent.change(campo(rotulo), { target: { value } });
const titulos = () => within(screen.getByRole('main')).queryAllByRole('link').map((a) => a.querySelector('[class*=titulo]')?.textContent);

test('lista: desativados no fim, sem telefone também, e busca por nome sem acento e por telefone', async () => {
  abrir('fornecedores/', <ListaDeFornecedores />);
  expect(await screen.findByRole('link', { name: /João/ })).toHaveTextContent(/^Seu João\(10\) 90000-0004Falta pagar, até agora, R\$ 90,002 lançamentos sem preço$/);
  expect(screen.getByRole('link', { name: /Antigo/ })).toHaveTextContent(/Falta pagar R\$ 400,00/);
  expect(screen.getByRole('link', { name: /Maria/ })).toHaveAttribute('href', expect.stringMatching(/\/fornecedores\/ver\/?\?id=f2$/));
  expect(screen.getByRole('link', { name: /Maria/ })).toHaveTextContent(/^MariaNada a pagar$/);
  expect(titulos()).toEqual(['Maria', 'Seu João', 'Antigo']);
  expect(screen.getByRole('heading', { name: 'Desativados' })).toBeInTheDocument();
  for (const [busca, achados] of [['joao', ['Seu João']], ['(10) 90000-0004', ['Seu João']], ['3333-4444', ['Antigo']], ['mar', ['Maria']]] as const) {
    digitar('Buscar fornecedor', busca);
    expect([busca, titulos()]).toEqual([busca, achados]);
  }
  digitar('Buscar fornecedor', ' xuxu ');
  expect(screen.getByText('Nenhum fornecedor encontrado para “xuxu”.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Novo fornecedor' })).toHaveAttribute('href', expect.stringMatching(/\/fornecedores\/novo\/?$/));
  cleanup();
  api['GET /fornecedores'] = () => ok({ fornecedores: [] });
  abrir('fornecedores/', <ListaDeFornecedores />);
  expect(await screen.findByText('Nenhum fornecedor cadastrado.')).toBeInTheDocument();
});

test('novo: só com o nome; erro no campo mantém o digitado, com o foco; salvo, volta para a lista', async () => {
  abrir('fornecedores/novo/', <PaginaNovoFornecedor />);
  await screen.findByLabelText('Nome do fornecedor');
  expect(campo('Telefone (opcional)')).toHaveAttribute('type', 'tel');
  expect([campo('Nome do fornecedor'), campo(DOCUMENTO)].map((c) => (c as HTMLInputElement).maxLength)).toEqual([80, 20]);
  expect(screen.queryByRole('button', { name: /Desativar/ })).toBeNull();
  digitar('Nome do fornecedor', 'Seu João');
  for (const [field, rotulo] of [['nome', 'Nome do fornecedor'], ['telefone', 'Telefone (opcional)'], ['documento', DOCUMENTO]]) {
    api['POST /fornecedores'] = () => recusa(400, 'X', 'Erro deste campo.', field);
    fireEvent.click(botao('Salvar'));
    await waitFor(() => expect(campo(rotulo)).toHaveFocus());
    expect(campo(rotulo)).toHaveAccessibleDescription('Erro deste campo.');
  }
  api['POST /fornecedores'] = () => ok({ fornecedor: joao });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(BASE));
  expect(corpoDe('POST')).toEqual({ nome: 'Seu João', telefone: '', documento: '' });
});

test('editar: "Ver como ficou" traz o que o outro salvou, e a versão nova vai ao salvar', async () => {
  abrir('fornecedores/editar/?fornecedor=f1', <EditarFornecedor />);
  expect(await screen.findByLabelText('Telefone (opcional)')).toHaveValue('(10) 90000-0004');
  expect(campo(DOCUMENTO)).toHaveValue('529.982.247-25');
  expect(campo(DOCUMENTO)).not.toHaveAccessibleDescription();
  digitar('Nome do fornecedor', 'Meu nome');
  api['PUT /fornecedores/f1'] = () => recusa(409, 'FORNECEDOR_MUDOU', 'Este cadastro mudou.');
  fireEvent.click(botao('Salvar'));
  const ver = await screen.findByRole('button', { name: 'Ver como ficou' });
  api['GET /fornecedores/f1'] = () => ok({ fornecedor: { ...joao, nome: 'Nome do sócio', versao: 4 } });
  fireEvent.click(ver);
  await waitFor(() => expect(campo('Nome do fornecedor')).toHaveValue('Nome do sócio'));
  api['PUT /fornecedores/f1'] = () => ok({ fornecedor: joao });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${BASE}ver/?id=f1`));
  expect(corpoDe('PUT')).toEqual({ nome: 'Nome do sócio', telefone: '(10) 90000-0004', documento: '529.982.247-25', versao: 4 });
});

test('desativar pergunta antes; reativar, não', async () => {
  abrir('fornecedores/editar/?fornecedor=f1', <EditarFornecedor />);
  fireEvent.click(await screen.findByRole('button', { name: 'Desativar fornecedor' }));
  const pergunta = screen.getByRole('dialog', { name: 'Desativar Seu João?' });
  expect(pergunta).toHaveAccessibleDescription('Ele sai das opções para novos lançamentos, e as pessoas dele deixam de entrar agora. O que já foi lançado e o que falta pagar continuam. Você pode reativar quando quiser.');
  api['PATCH /fornecedores/f1'] = () => ok({ fornecedor: { ...joao, ativo: false } });
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Desativar' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${BASE}ver/?id=f1`));
  expect(corpoDe('PATCH')).toEqual({ ativo: false });
  cleanup();
  api['GET /fornecedores/f1'] = () => ok({ fornecedor: { ...joao, ativo: false } });
  abrir('fornecedores/editar/?fornecedor=f1', <EditarFornecedor />);
  fireEvent.click(await screen.findByRole('button', { name: 'Reativar fornecedor' }));
  await waitFor(() => expect(corpoDe('PATCH')).toEqual({ ativo: true }));
});

test('o link guardado, com `?id=`, abre o cadastro e troca o endereço, para "Voltar" saber de quem é', async () => {
  abrir('fornecedores/editar/?id=f1', <EditarFornecedor />);
  expect(await screen.findByLabelText('Nome do fornecedor')).toHaveValue('Seu João');
  expect(router.replace).toHaveBeenCalledWith(`${BASE}editar/?fornecedor=f1`);
});

test('id que falta ou não existe leva para a lista', async () => {
  api['GET /fornecedores/x'] = () => recusa(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado.');
  for (const busca of ['', '?fornecedor=x', '?id=x']) {
    abrir(`fornecedores/editar/${busca}`, <EditarFornecedor />);
    expect(await screen.findByText('Fornecedor não encontrado.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver fornecedores' })).toHaveAttribute('href', expect.stringMatching(/\/fornecedores\/?$/));
    cleanup();
  }
});

test.each([
  ['fornecedor', 'fornecedores', <PaginaNovoFornecedor key="f" />, undefined],
  ['cliente', 'clientes', <PaginaNovoCliente key="c" />, 'Não é preciso para vender.'],
])('aviso no %s novo: só ao sair do campo, some ao corrigir ou apagar, e salvar funciona com ele', async (coisa, rota, tela, dica) => {
  abrir(`${rota}/novo/`, tela);
  const documento = await screen.findByLabelText(DOCUMENTO);
  const aviso = () => screen.queryByText(AVISO);
  // A região já está na página, vazia, antes do aviso: sem isso, o leitor de tela não o lê.
  const regiao = documento.parentElement!.querySelector('[aria-live=polite]')!;
  expect(regiao).toBeEmptyDOMElement();
  for (const conserto of ['529.982.247-25', '']) {
    digitar(DOCUMENTO, '123');
    expect(aviso()).toBeNull();
    fireEvent.blur(documento);
    await waitFor(() => expect(regiao).toHaveTextContent(AVISO));
    expect(documento).toHaveAccessibleDescription([AVISO, dica].filter(Boolean).join(' '));
    // É dica, não erro.
    expect(documento).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(botao('Salvar')).toBeEnabled();
    digitar(DOCUMENTO, '1234');
    expect(aviso()).toBeInTheDocument();
    digitar(DOCUMENTO, conserto);
    expect(aviso()).toBeNull();
  }
  digitar(`Nome do ${coisa}`, 'Feira');
  digitar(DOCUMENTO, ' 111.111.111-11');
  fireEvent.blur(documento);
  await waitFor(() => expect(aviso()).toBeInTheDocument());
  api[`POST /${rota}`] = () => ok({ [coisa]: { ...joao, id: 'n1' } });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(corpoDe('POST')).toMatchObject({ nome: 'Feira', documento: ' 111.111.111-11' });
});

test('aviso ao abrir a edição com documento errado, em cliente e em fornecedor', async () => {
  api['GET /fornecedores/f1'] = () => ok({ fornecedor: { ...joao, documento: '529.982.247-24' } });
  for (const [endereco, tela] of [['fornecedores/editar/?fornecedor=f1', <EditarFornecedor key="f" />], ['clientes/editar/?cliente=c1', <EditarCliente key="c" />]] as const) {
    abrir(endereco, tela);
    expect(await screen.findByLabelText(DOCUMENTO)).toHaveAccessibleDescription(expect.stringContaining(AVISO));
    expect(screen.getByLabelText(DOCUMENTO)).not.toHaveFocus();
    cleanup();
  }
});

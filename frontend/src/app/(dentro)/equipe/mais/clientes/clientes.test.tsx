// @vitest-environment jsdom
// Clientes e endereços dentro da moldura, com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { Cliente, ClienteDaLista, Endereco } from '@/types/api';
import EditarCliente from './editar/EditarCliente';
import EditarEndereco from './endereco/EditarEndereco';
import NovoEndereco from './endereco-novo/NovoEndereco';
import ListaDeClientes from './ListaDeClientes';
import PaginaNovoCliente from './novo/page';
import VerCliente from './ver/VerCliente';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const BASE = '/equipe/mais/clientes/';
const flores: Endereco = { id: 'e1', descricao: 'Rua das Flores, 120', referencia: 'Portão azul', ativo: true, versao: 2 };
const velho: Endereco = { id: 'e2', descricao: 'Rua Velha, 1', referencia: null, ativo: false, versao: 1 };
const joao: Cliente = { id: 'c1', nome: 'Mercado do João', telefone: '10900000004', documento: '12.ABC', ativo: true, versao: 3, enderecos: [flores, velho] };
const LISTA: ClienteDaLista[] = [
  { id: 'c3', nome: 'Antigo', telefone: '1033334444', ativo: false, enderecosAtivos: 0 },
  { id: 'c1', nome: 'Mercado do João', telefone: '10900000004', ativo: true, enderecosAtivos: 1 },
  { id: 'c2', nome: 'Padaria', telefone: '10900000005', ativo: true, enderecosAtivos: 0 },
];

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const recusa = (status: number, code: string, message: string, field?: string) =>
  new Response(JSON.stringify({ success: false, error: { code, message, field } }), { status });
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));

let api: Record<string, () => Response | Promise<Response>>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  const resposta = api[`${init.method} ${url.replace('/api', '')}`];
  if (!resposta) throw new Error(`Chamada sem resposta: ${init.method} ${url}`);
  return resposta();
});
const chamadas = (inicio: string) => fetchMock.mock.calls.filter(([url, init]) => `${init.method} ${url.replace('/api', '')}`.startsWith(inicio));
const corpoDe = (inicio: string) => JSON.parse(chamadas(inicio).at(-1)?.[1].body as string);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  api = {
    'GET /sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /clientes': () => ok({ clientes: LISTA }),
    'GET /clientes/c1': () => ok({ cliente: joao }),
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
  window.history.replaceState(null, '', BASE + endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const botao = (name: string) => screen.getByRole('button', { name });
const digitar = (rotulo: string, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
const principal = () => within(screen.getByRole('main'));
const titulos = () => principal().queryAllByRole('link').map((a) => a.querySelector('[class*=titulo]')?.textContent);

test('lista: desativados no fim, "Sem endereço" e busca por nome sem acento e por telefone', async () => {
  abrir('', <ListaDeClientes />);
  expect(await screen.findByRole('link', { name: /Padaria/ })).toHaveTextContent('Padaria(10) 90000-0005Sem endereço');
  expect(screen.getByRole('link', { name: /João/ })).toHaveTextContent(/^Mercado do João\(10\) 90000-0004$/);
  expect(titulos()).toEqual(['Mercado do João', 'Padaria', 'Antigo']);
  for (const [busca, achados] of [
    ['joao', ['Mercado do João']], ['(10) 90000-0005', ['Padaria']], ['10900000005', ['Padaria']], ['3333-4444', ['Antigo']], ['0000', ['Mercado do João', 'Padaria']],
  ] as const) {
    digitar('Buscar cliente', busca);
    expect([busca, titulos()]).toEqual([busca, achados]);
  }
  digitar('Buscar cliente', ' xuxu ');
  expect(screen.getByText('Nenhum cliente encontrado para “xuxu”.')).toBeInTheDocument();
  cleanup();
  api['GET /clientes'] = () => ok({ clientes: [] });
  abrir('', <ListaDeClientes />);
  expect(await screen.findByText('Nenhum cliente cadastrado.')).toBeInTheDocument();
});

test('novo: erro no campo mantém o digitado; dando certo, abre o cliente criado e avisa lá', async () => {
  const { rerender } = abrir('novo/', <PaginaNovoCliente />);
  await screen.findByLabelText('Nome do cliente');
  expect(screen.getByLabelText('Telefone de contato')).toHaveAttribute('type', 'tel');
  expect(screen.getByLabelText('Telefone de contato')).not.toHaveAccessibleDescription();
  expect(screen.getByLabelText('CPF ou CNPJ (opcional)')).toHaveAccessibleDescription('Não é preciso para vender.');
  digitar('Nome do cliente', 'Mercado do João');
  digitar('Telefone de contato', '90000-0004');
  for (const [field, rotulo] of [['nome', 'Nome do cliente'], ['telefone', 'Telefone de contato'], ['documento', 'CPF ou CNPJ (opcional)']]) {
    api['POST /clientes'] = () => recusa(400, 'X', 'Erro deste campo.', field);
    fireEvent.click(botao('Salvar'));
    await waitFor(() => expect(screen.getByLabelText(rotulo)).toHaveFocus());
    expect(screen.getByLabelText(rotulo)).toHaveAccessibleDescription(expect.stringContaining('Erro deste campo.'));
  }
  expect(screen.getByLabelText('Telefone de contato')).toHaveValue('90000-0004');

  api['POST /clientes'] = () => ok({ cliente: joao });
  const antes = chamadas('POST').length;
  fireEvent.click(botao('Salvar'));
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${BASE}ver/?id=c1`));
  expect(chamadas('POST')).toHaveLength(antes + 1);
  expect(corpoDe('POST')).toEqual({ nome: 'Mercado do João', telefone: '90000-0004', documento: '' });
  window.history.replaceState(null, '', `${BASE}ver/?id=c1`);
  rerender(<Area><VerCliente /></Area>);
  expect(await screen.findByText('CPF ou CNPJ: 12.ABC')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Cliente salvo.');
});

test('cliente: dados, endereços e links com os ids certos', async () => {
  abrir('ver/?id=c1', <VerCliente />);
  expect(await screen.findByRole('heading', { level: 2, name: 'Mercado do João' })).toBeInTheDocument();
  expect(screen.getByText('(10) 90000-0004')).toBeInTheDocument();
  const enderecos = within(screen.getByRole('region', { name: 'Endereços' }));
  expect(enderecos.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')?.replace('/?', '?')])).toEqual([
    ['Rua das Flores, 120Portão azul', `${BASE}endereco?cliente=c1&id=e1`],
    ['Rua Velha, 1', `${BASE}endereco?cliente=c1&id=e2`],
    ['Adicionar endereço', `${BASE}endereco-novo?cliente=c1`],
  ]);
  expect(enderecos.getByRole('heading', { level: 3, name: 'Desativados' })).toBeInTheDocument();
  expect(screen.queryByText(/Este cliente está desativado/)).toBeNull();

  fireEvent.click(botao('Desativar cliente'));
  const pergunta = screen.getByRole('dialog', { name: 'Desativar Mercado do João?' });
  expect(pergunta).toHaveAccessibleDescription(
    'As pessoas dele deixam de entrar no sistema agora. Notas, pagamentos e saldo continuam guardados. Você pode reativar quando quiser.'
  );
  api['PATCH /clientes/c1'] = () => ok({ cliente: { ...joao, ativo: false } });
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Desativar' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(BASE));
  expect(corpoDe('PATCH')).toEqual({ ativo: false });
});

test('cliente desativado e sem endereço: avisa e oferece reativar', async () => {
  api['GET /clientes/c1'] = () => ok({ cliente: { ...joao, documento: null, ativo: false, enderecos: [] } });
  abrir('ver/?id=c1', <VerCliente />);
  expect(await screen.findByText('Este cliente está desativado. As pessoas dele não conseguem entrar.')).toBeInTheDocument();
  expect(screen.getByText('Nenhum endereço cadastrado.')).toBeInTheDocument();
  expect(screen.queryByText(/CPF/)).toBeNull();
  expect(botao('Reativar cliente')).toBeInTheDocument();
});

test('editar cliente: "Ver como ficou" traz o que o outro salvou, e salvar volta para o cliente', async () => {
  abrir('editar/?cliente=c1', <EditarCliente />);
  expect(await screen.findByLabelText('Telefone de contato')).toHaveValue('(10) 90000-0004');
  expect(screen.getByLabelText('Telefone de contato')).toHaveAccessibleDescription('O telefone para entrar no sistema fica em Pessoas.');
  digitar('Nome do cliente', 'Meu nome');
  api['PUT /clientes/c1'] = () => recusa(409, 'CLIENTE_MUDOU', 'Este cadastro mudou.');
  fireEvent.click(botao('Salvar'));
  const ver = await screen.findByRole('button', { name: 'Ver como ficou' });
  api['GET /clientes/c1'] = semRede;
  fireEvent.click(ver);
  expect(await screen.findByText(/^Não foi possível ver como ficou\./)).toBeInTheDocument();
  expect(screen.getByLabelText('Nome do cliente')).toHaveValue('Meu nome');
  api['GET /clientes/c1'] = () => ok({ cliente: { ...joao, nome: 'Nome do sócio', versao: 4 } });
  fireEvent.click(ver);
  await waitFor(() => expect(screen.getByLabelText('Nome do cliente')).toHaveValue('Nome do sócio'));
  api['PUT /clientes/c1'] = () => ok({ cliente: joao });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${BASE}ver/?id=c1`));
  expect(corpoDe('PUT')).toEqual({ nome: 'Nome do sócio', telefone: '(10) 90000-0004', documento: '12.ABC', versao: 4 });
});

test('endereço: criar, editar, "Ver como ficou" e desativar terminam no cliente certo', async () => {
  const { unmount } = abrir('endereco-novo/?cliente=c1', <NovoEndereco />);
  expect(await screen.findByLabelText('Endereço')).toHaveAccessibleDescription('Rua, número, bairro e cidade.');
  digitar('Endereço', 'Rua Nova, 5');
  api['POST /clientes/c1/enderecos'] = () => recusa(409, 'ENDERECO_REPETIDO', 'Este cliente já tem este endereço.', 'descricao');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(screen.getByLabelText('Endereço')).toHaveFocus());
  expect(screen.getByLabelText('Endereço')).toHaveValue('Rua Nova, 5');
  api['POST /clientes/c1/enderecos'] = () => ok({ endereco: flores });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${BASE}ver/?id=c1`));
  expect(corpoDe('POST')).toEqual({ descricao: 'Rua Nova, 5', referencia: '' });
  unmount();
  router.replace.mockClear();

  abrir('endereco/?cliente=c1&id=e1', <EditarEndereco />);
  expect(await screen.findByLabelText('Endereço')).toHaveAccessibleDescription('Use para corrigir. Se o lugar mudou, cadastre outro endereço e desative este.');
  api['PUT /clientes/c1/enderecos/e1'] = () => recusa(409, 'ENDERECO_MUDOU', 'Este cadastro mudou.');
  api['GET /clientes/c1'] = () => ok({ cliente: { ...joao, enderecos: [{ ...flores, referencia: 'Portão verde', versao: 3 }] } });
  fireEvent.click(botao('Salvar'));
  fireEvent.click(await screen.findByRole('button', { name: 'Ver como ficou' }));
  await waitFor(() => expect(screen.getByLabelText('Ponto de referência (opcional)')).toHaveValue('Portão verde'));
  fireEvent.click(botao('Salvar'));
  await screen.findByRole('button', { name: 'Ver como ficou' });
  expect(corpoDe('PUT')).toEqual({ descricao: 'Rua das Flores, 120', referencia: 'Portão verde', versao: 3 });

  fireEvent.click(botao('Desativar endereço'));
  const pergunta = screen.getByRole('dialog', { name: 'Desativar Rua das Flores, 120?' });
  expect(pergunta).toHaveAccessibleDescription('Ele sai das opções para novos pedidos. Entregas já marcadas continuam. Você pode reativar quando quiser.');
  api['PATCH /clientes/c1/enderecos/e1'] = () => ok({ endereco: { ...flores, ativo: false } });
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Desativar' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${BASE}ver/?id=c1`));
});

test('id que falta ou não existe, em todas as telas', async () => {
  api['GET /clientes/x'] = () => recusa(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
  const telas = [['ver/', 'id', <VerCliente key="1" />], ['editar/', 'cliente', <EditarCliente key="2" />], ['endereco-novo/', 'cliente', <NovoEndereco key="3" />], ['endereco/', 'cliente', <EditarEndereco key="4" />]] as const;
  for (const [caminho, campo, tela] of telas) {
    for (const busca of ['', `?${campo}=x`]) {
      abrir(caminho + busca, tela);
      expect(await screen.findByText('Cliente não encontrado.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Ver clientes' })).toHaveAttribute('href', expect.stringMatching(/\/clientes\/?$/));
      expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
      cleanup();
    }
  }
  for (const busca of ['?cliente=c1', '?cliente=c1&id=x']) {
    abrir(`endereco/${busca}`, <EditarEndereco />);
    expect(await screen.findByText('Endereço não encontrado.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver cliente' })).toHaveAttribute('href', expect.stringMatching(/\/clientes\/ver\/?\?id=c1$/));
    cleanup();
  }
});

test('saiu antes da resposta: o cliente criado vira aviso e não troca de tela', async () => {
  const { rerender } = abrir('novo/', <PaginaNovoCliente />);
  await screen.findByLabelText('Nome do cliente');
  digitar('Nome do cliente', 'Feira');
  let responder: (r: Response) => void = () => {};
  const espera = new Promise<Response>((resolve) => (responder = resolve));
  api['POST /clientes'] = () => espera;
  fireEvent.click(botao('Salvar'));
  window.history.replaceState(null, '', BASE);
  rerender(<Area><ListaDeClientes /></Area>);
  await screen.findByRole('link', { name: /Padaria/ });
  api['GET /clientes'] = () => ok({ clientes: [...LISTA, { ...LISTA[2], id: 'c9', nome: 'Feira' }] });
  await act(async () => responder(ok({ cliente: { ...joao, id: 'c9', nome: 'Feira' } })));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('O cliente Feira foi salvo.'));
  expect(await screen.findByRole('link', { name: /Feira/ })).toBeInTheDocument();
  expect(router.replace).not.toHaveBeenCalled();
});

test('os campos param no limite que a API aceita', async () => {
  abrir('endereco/?cliente=c1&id=e1', <EditarEndereco />);
  await screen.findByLabelText('Endereço');
  const limite = (rotulo: string) => (screen.getByLabelText(rotulo) as HTMLInputElement).maxLength;
  expect([limite('Endereço'), limite('Ponto de referência (opcional)')]).toEqual([160, 120]);
  cleanup();
  abrir('novo/', <PaginaNovoCliente />);
  await screen.findByLabelText('Nome do cliente');
  expect([limite('Nome do cliente'), limite('CPF ou CNPJ (opcional)')]).toEqual([80, 20]);
});

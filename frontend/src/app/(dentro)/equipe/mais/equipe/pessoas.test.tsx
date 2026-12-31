// @vitest-environment jsdom
// Pessoas do cliente, equipe e a tela do link dentro da moldura, com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import { createQueryClient } from '@/components/QueryProvider';
import type { Cliente, LinkGerado, Pessoa } from '@/types/api';
import EditarPessoa from '../clientes/pessoa/EditarPessoa';
import NovaPessoa from '../clientes/pessoa-nova/NovaPessoa';
import VerCliente from '../clientes/ver/VerCliente';
import EditarDaEquipe from './editar/EditarDaEquipe';
import ListaDaEquipe from './ListaDaEquipe';
import NovaDaEquipe from './nova/page';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const MAIS = '/equipe/mais/';
const DO_JOAO = `${MAIS}clientes/ver/?id=c1`;
const TOKEN = 'token-secreto_123';
const cliente: Cliente = { id: 'c1', nome: 'Mercado do João', telefone: '10900000004', documento: null, ativo: true, versao: 1, enderecos: [] };
const tio: Pessoa = { id: '1', nome: 'Tio', telefone: '10900000001', papel: 'admin', clienteId: null, fornecedorId: null, ativo: true, versao: 1, temSenha: true, linkAte: null };
const ana: Pessoa = { ...tio, id: 'p2', nome: 'Ana', telefone: '10900000002', papel: 'funcionario', versao: 4 };
const rosa: Pessoa = { ...ana, id: 'p3', nome: 'Rosa', telefone: '10900000003', papel: 'cliente', clienteId: 'c1', temSenha: false, linkAte: '2027-01-02T18:00:00.000Z' };
const LINK: LinkGerado = { nome: 'Ana', telefone: '10900000002', papel: 'funcionario', expiraEm: '2027-01-02T18:00:00.000Z', caminho: `/convite/#${TOKEN}` };
const ENDERECO = `${window.location.origin}/convite/#${TOKEN}`;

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

let client: QueryClient;
const consoles = (['log', 'info', 'warn', 'error'] as const).map((nome) => vi.spyOn(console, nome));
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  client = createQueryClient();
  api = {
    'GET /sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /clientes/c1': () => ok({ cliente }),
    'GET /clientes/c1/pessoas': () => ok({ pessoas: [rosa] }),
    'GET /perfis': () => ok({ pessoas: [ana, tio] }),
    'GET /perfis/1': () => ok({ pessoa: tio }),
    'GET /perfis/p2': () => ok({ pessoa: ana }),
    'GET /perfis/p3': () => ok({ pessoa: rosa }),
    'POST /convites': () => ok(LINK),
    'POST /perfis/p2/convite': () => ok(LINK),
  };
  HTMLDialogElement.prototype.showModal = function abrirDialogo() {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  client.clear();
  localStorage.clear();
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'clipboard');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const naMoldura = (conteudo: React.ReactNode) => (
  <QueryClientProvider client={client}>
    <Area>{conteudo}</Area>
  </QueryClientProvider>
);
function abrir(endereco: string, conteudo: React.ReactNode) {
  // Cada abertura começa sem nada na memória, como depois de o app fechar.
  client.clear();
  window.history.replaceState(null, '', MAIS + endereco);
  return render(naMoldura(conteudo));
}
const ter = (nome: 'share' | 'clipboard', value: unknown) => Object.defineProperty(navigator, nome, { value, configurable: true });
const botao = (name: string) => screen.getByRole('button', { name });
const digitar = (rotulo: string, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
const cartoes = () => within(screen.getByRole('main')).getAllByRole('link').map((a) => a.textContent);
async function verLink() {
  const titulo = await screen.findByRole('heading', { name: 'Link de acesso de Ana' });
  await waitFor(() => expect(titulo).toHaveFocus());
}
async function gerarNaEquipe() {
  const tela = abrir('equipe/nova/', <NovaDaEquipe />);
  await screen.findByLabelText('Nome');
  digitar('Nome', 'Ana');
  digitar('Telefone com DDD', '10900000002');
  digitar('Papel', 'funcionario');
  fireEvent.click(botao('Salvar e gerar link'));
  return tela;
}

test('equipe: papel, situação do acesso e desativadas no fim, sem etiqueta', async () => {
  const linkAte = '2027-01-02T18:00:00.000Z';
  api['GET /perfis'] = () =>
    ok({
      pessoas: [
        { ...ana, id: 'a', nome: 'A', ativo: false, temSenha: false }, { ...ana, id: 'b', nome: 'B', temSenha: false }, { ...ana, id: 'c', nome: 'C', temSenha: false, linkAte },
        { ...ana, id: 'd', nome: 'D', linkAte }, tio,
      ],
    });
  abrir('equipe/', <ListaDaEquipe />);
  await screen.findByRole('link', { name: /^Tio/ });
  const fone = '(10) 90000-0002Funcionário';
  expect(cartoes()).toEqual([
    `B${fone}Sem acesso. Gere um novo link`, `C${fone}Link vale até 02/01, 15:00`, `D${fone}Link de nova senha até 02/01, 15:00`, 'Tio(10) 90000-0001Administrador', `A${fone}`,
  ]);
  expect(screen.getByRole('heading', { name: 'Desativadas' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Nova pessoa' })).toHaveAttribute('href', expect.stringMatching(/\/equipe\/nova\/?$/));
});

test('cliente: seção Pessoas com os ids certos, vazia, e a falha dela não esconde o resto', async () => {
  abrir('clientes/ver/?id=c1', <VerCliente />);
  const secao = within(await screen.findByRole('region', { name: 'Pessoas' }));
  const cartao = await secao.findByRole('link', { name: /Rosa/ });
  expect(cartao).toHaveTextContent(/^Rosa\(10\) 90000-0003Link vale até 02\/01, 15:00$/);
  expect(cartao).toHaveAttribute('href', expect.stringMatching(/\/clientes\/pessoa\/?\?cliente=c1&id=p3$/));
  expect(secao.getByRole('link', { name: 'Adicionar pessoa' })).toHaveAttribute('href', expect.stringMatching(/\/pessoa-nova\/?\?cliente=c1$/));
  cleanup();
  api['GET /clientes/c1/pessoas'] = semRede;
  abrir('clientes/ver/?id=c1', <VerCliente />);
  expect(await screen.findByText('Nenhum endereço cadastrado.')).toBeInTheDocument();
  api['GET /clientes/c1/pessoas'] = () => ok({ pessoas: [] });
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
  expect(await screen.findByText('Nenhuma pessoa cadastrada.')).toBeInTheDocument();
});

test('nova pessoa do cliente: diz de quem é, sugere o telefone só para a primeira, e "Pronto" volta ao cliente', async () => {
  abrir('clientes/pessoa-nova/?cliente=c1', <NovaPessoa />);
  expect(await screen.findByText('Pessoa de Mercado do João')).toBeInTheDocument();
  expect(screen.getByLabelText('Telefone com DDD')).toHaveValue('');
  expect(screen.queryByLabelText('Papel')).toBeNull();
  cleanup();
  api['GET /clientes/c1/pessoas'] = () => ok({ pessoas: [] });
  abrir('clientes/pessoa-nova/?cliente=c1', <NovaPessoa />);
  await waitFor(() => expect(screen.getByLabelText('Telefone com DDD')).toHaveValue('(10) 90000-0004'));
  digitar('Nome', 'Ana');
  fireEvent.click(botao('Salvar e gerar link'));
  await verLink();
  expect(corpoDe('POST /convites')).toEqual({ nome: 'Ana', telefone: '(10) 90000-0004', papel: 'cliente', clienteId: 'c1' });
  expect(screen.getByRole('link', { name: 'Pronto' })).toHaveAttribute('href', DO_JOAO.replace('ver/', 'ver'));
});

test('nova da equipe: papel sem escolha, aviso no administrador, erro no campo mantém tudo e resposta perdida', async () => {
  abrir('equipe/nova/', <NovaDaEquipe />);
  const papel = await screen.findByLabelText('Papel');
  expect(papel).toHaveValue('');
  digitar('Nome', 'Ana');
  digitar('Telefone com DDD', '10 90000-0002');
  for (const [field, rotulo] of [['papel', 'Papel'], ['nome', 'Nome'], ['telefone', 'Telefone com DDD']]) {
    api['POST /convites'] = () => recusa(409, 'X', 'Erro deste campo.', field);
    fireEvent.click(botao('Salvar e gerar link'));
    await waitFor(() => expect(screen.getByLabelText(rotulo)).toHaveFocus());
    expect(screen.getByLabelText(rotulo)).toHaveAccessibleDescription(expect.stringContaining('Erro deste campo.'));
  }
  expect(corpoDe('POST /convites')).toEqual({ nome: 'Ana', telefone: '10 90000-0002', papel: '' });
  digitar('Papel', 'admin');
  expect(papel).toHaveAccessibleDescription('Vê e muda tudo, inclusive o financeiro.');
  api['POST /convites'] = semRede;
  fireEvent.click(botao('Salvar e gerar link'));
  expect(await screen.findByText('Sem resposta do sistema. A pessoa pode ter sido cadastrada. Confira na lista.')).toBeInTheDocument();
  expect(screen.getByLabelText('Nome')).toHaveValue('Ana');
  expect(papel).toHaveValue('admin');
});

test('o link aparece uma vez, com toque duplo gera um só, e o token não fica em nenhum outro lugar', async () => {
  ter('share', vi.fn());
  await gerarNaEquipe();
  fireEvent.click(botao('Salvar e gerar link'));
  await verLink();
  expect(chamadas('POST')).toHaveLength(1);
  expect(screen.getByText('Envie para (10) 90000-0002. Vale até 02/01/2027, 15:00, e só funciona uma vez.')).toBeInTheDocument();
  expect(screen.getByText('Este link aparece só agora. Se perder, gere outro.')).toBeInTheDocument();
  expect(screen.getByLabelText('Link')).toHaveValue(ENDERECO);
  expect(screen.getByLabelText('Link')).toHaveAttribute('readonly');
  expect(screen.queryByLabelText('Nome')).toBeNull();

  const cache = client.getQueryCache().getAll().map(({ queryKey, state }) => [queryKey, state]);
  const lugares = JSON.stringify([
    cache, client.getMutationCache().getAll().length, { ...localStorage }, { ...sessionStorage }, window.location.href, window.history.state,
    router.push.mock.calls, router.replace.mock.calls, consoles.map((c) => c.mock.calls),
    [...document.querySelectorAll('a')].map((a) => a.href), fetchMock.mock.calls.map(([url]) => url),
  ]);
  expect(lugares).toContain('sessao');
  expect(lugares).not.toContain(TOKEN);
});

test('compartilhar: envia só texto; desistir não é erro, outra falha manda copiar, e dois toques abrem uma vez', async () => {
  let terminar: (erro?: Error) => void = () => {};
  const share = vi.fn(() => new Promise<void>((resolve, reject) => (terminar = (erro) => (erro ? reject(erro) : resolve()))));
  ter('share', share);
  await gerarNaEquipe();
  await verLink();
  expect(screen.queryByRole('link', { name: 'Abrir conversa no WhatsApp' })).toBeNull();
  fireEvent.click(botao('Compartilhar'));
  fireEvent.click(botao('Compartilhar'));
  expect(share.mock.calls).toEqual([[{ text: `Olá, Ana! Este é o seu link para entrar no sistema: ${ENDERECO} Vale até 02/01/2027 e só funciona uma vez.` }]]);
  await act(async () => terminar(new DOMException('x', 'AbortError')));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(botao('Compartilhar'));
  await act(async () => terminar(new DOMException('x', 'NotAllowedError')));
  expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível compartilhar. Copie o link.');
  expect(screen.getByLabelText('Link')).toHaveValue(ENDERECO);
});

test('copiar: dá certo, falha selecionando o campo, e sem compartilhar aparece a conversa sem o token no endereço', async () => {
  const writeText = vi.fn(async () => {});
  ter('clipboard', { writeText });
  await gerarNaEquipe();
  await verLink();
  expect(screen.queryByRole('button', { name: 'Compartilhar' })).toBeNull();
  const conversa = screen.getByRole('link', { name: 'Abrir conversa no WhatsApp' });
  expect([conversa.getAttribute('href'), conversa.getAttribute('target'), conversa.getAttribute('rel')]).toEqual(['https://wa.me/5510900000002', '_blank', 'noopener noreferrer']);
  expect(conversa).toHaveAccessibleDescription('Copie o link antes e cole na conversa.');
  fireEvent.click(botao('Copiar link'));
  const copiado = await screen.findByText('Link copiado.');
  expect(copiado.closest('[role=status]')).not.toBeNull();
  expect(writeText).toHaveBeenCalledWith(ENDERECO);
  // Sem permissão, e em `http` fora do próprio computador.
  for (const quebrado of [{ writeText: () => Promise.reject(new Error('x')) }, undefined]) {
    ter('clipboard', quebrado);
    fireEvent.click(botao('Copiar link'));
    expect(await screen.findByText('Não foi possível copiar. Segure o dedo no link para copiar.')).toBeInTheDocument();
    expect(screen.queryByText('Link copiado.')).toBeNull();
    const campo = screen.getByLabelText<HTMLInputElement>('Link');
    expect(campo).toHaveFocus();
    expect([campo.selectionStart, campo.selectionEnd]).toEqual([0, ENDERECO.length]);
  }
});

test('saiu antes da resposta: o link é descartado e vira aviso até "Entendi", ao cadastrar e ao gerar outro', async () => {
  for (const [endereco, tela, chamada, texto] of [
    ['equipe/nova/', <NovaDaEquipe key="1" />, 'POST /convites', 'Ana foi cadastrada, mas o link não apareceu porque você saiu da tela. Abra o cadastro e gere outro.'],
    ['equipe/editar/?id=p2', <EditarDaEquipe key="2" />, 'POST /perfis/p2/convite', 'O link de Ana foi gerado, mas não apareceu porque você saiu da tela. Gere outro.'],
  ] as const) {
    let responder: (r: Response) => void = () => {};
    const espera = new Promise<Response>((resolve) => (responder = resolve));
    api[chamada] = () => espera;
    const { rerender } = abrir(endereco, tela);
    if (chamada === 'POST /convites') fireEvent.click(await screen.findByRole('button', { name: 'Salvar e gerar link' }));
    else {
      fireEvent.click(await screen.findByRole('button', { name: 'Gerar novo link' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Gerar link' }));
    }
    window.history.replaceState(null, '', `${MAIS}equipe/`);
    rerender(naMoldura(<ListaDaEquipe />));
    await screen.findByRole('link', { name: /^Tio/ });
    await act(async () => responder(ok(LINK)));
    expect(await screen.findByText(texto)).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(JSON.stringify(client.getQueryCache().getAll().map(({ state }) => state))).not.toContain(TOKEN);
    fireEvent.click(botao('Entendi'));
    await waitFor(() => expect(screen.queryByText(texto)).toBeNull());
    cleanup();
  }
});

test('editar da equipe: dica, papel, "Ver como ficou", novo link e desativar', async () => {
  abrir('equipe/editar/?id=p2', <EditarDaEquipe />);
  expect(await screen.findByLabelText('Telefone com DDD')).toHaveAccessibleDescription(
    'Se mudar o telefone, a pessoa sai de todos os aparelhos e entra com o número novo e a mesma senha.'
  );
  expect(screen.getByLabelText('Papel')).toHaveValue('funcionario');
  digitar('Papel', 'admin');
  api['PUT /perfis/p2'] = () => recusa(409, 'PESSOA_MUDOU', 'Este cadastro mudou.');
  api['GET /perfis/p2'] = () => ok({ pessoa: { ...ana, nome: 'Ana Maria', versao: 5 } });
  fireEvent.click(botao('Salvar'));
  fireEvent.click(await screen.findByRole('button', { name: 'Ver como ficou' }));
  await waitFor(() => expect(screen.getByLabelText('Nome')).toHaveValue('Ana Maria'));
  expect(corpoDe('PUT')).toEqual({ nome: 'Ana', telefone: '(10) 90000-0002', papel: 'admin', versao: 4 });
  api['PUT /perfis/p2'] = () => ok({ pessoa: ana });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${MAIS}equipe/`));
  expect(corpoDe('PUT')).toMatchObject({ papel: 'funcionario', versao: 5 });
  cleanup();

  abrir('equipe/editar/?id=p2', <EditarDaEquipe />);
  fireEvent.click(await screen.findByRole('button', { name: 'Desativar pessoa' }));
  expect(screen.getByRole('dialog', { name: 'Desativar Ana Maria?' })).toHaveAccessibleDescription(
    'A pessoa deixa de entrar no sistema agora. O que ela já fez continua registrado. Você pode reativar quando quiser.'
  );
  cleanup();
  abrir('equipe/editar/?id=p2', <EditarDaEquipe />);
  fireEvent.click(await screen.findByRole('button', { name: 'Gerar novo link' }));
  const pergunta = screen.getByRole('dialog', { name: 'Gerar novo link para Ana Maria?' });
  expect(pergunta).toHaveAccessibleDescription('A pessoa sai de todos os aparelhos agora. A senha atual vale até ela criar outra.');
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Gerar link' }));
  await verLink();
});

test('pessoa do cliente: sem papel, dicas de quem não tem senha, e sem link com ela ou o cliente desativado', async () => {
  abrir('clientes/pessoa/?cliente=c1&id=p3', <EditarPessoa />);
  expect(await screen.findByLabelText('Telefone com DDD')).toHaveAccessibleDescription('Se mudar o telefone, o link enviado deixa de valer.');
  expect(screen.queryByLabelText('Papel')).toBeNull();
  expect(screen.queryByText('Reative para gerar um link.')).toBeNull();
  fireEvent.click(botao('Gerar novo link'));
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription('O link anterior deixa de valer.');
  api['PUT /perfis/p3'] = () => ok({ pessoa: rosa });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(DO_JOAO));
  expect(corpoDe('PUT')).toEqual({ nome: 'Rosa', telefone: '(10) 90000-0003', versao: 4 });
  cleanup();
  for (const [doCliente, daPessoa, aviso] of [[false, true, 'O cliente está desativado. Reative o cadastro dele para gerar um link.'], [true, false, 'Reative para gerar um link.']] as const) {
    api['GET /clientes/c1'] = () => ok({ cliente: { ...cliente, ativo: doCliente } });
    api['GET /perfis/p3'] = () => ok({ pessoa: { ...rosa, ativo: daPessoa } });
    abrir('clientes/pessoa/?cliente=c1&id=p3', <EditarPessoa />);
    expect(await screen.findByText(aviso)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gerar novo link' })).toBeNull();
    cleanup();
  }
});

test('a própria conta: só nome e telefone, e salvar consulta a sessão de novo', async () => {
  abrir('equipe/editar/?id=1', <EditarDaEquipe />);
  expect(await screen.findByText('Para trocar o seu papel, a sua senha ou desativar o seu acesso, peça a outro administrador.')).toBeInTheDocument();
  expect(screen.getByLabelText('Telefone com DDD')).toHaveAccessibleDescription('Se mudar o telefone, você continua neste aparelho e sai dos outros. A senha é a mesma.');
  expect(screen.queryByLabelText('Papel')).toBeNull();
  expect(within(screen.getByRole('main')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Salvar']);
  digitar('Nome', 'Titio');
  const antes = chamadas('GET /sessao').length;
  api['PUT /perfis/1'] = () => ok({ pessoa: { ...tio, nome: 'Titio' } });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(chamadas('GET /sessao').length).toBe(antes + 1));
  expect(corpoDe('PUT')).toEqual({ nome: 'Titio', telefone: '(10) 90000-0001', versao: 1 });
});

test('id que falta, não existe ou é de outro lugar', async () => {
  api['GET /perfis/x'] = () => recusa(404, 'PERFIL_NAO_ENCONTRADO', 'Pessoa não encontrada.');
  for (const [endereco, tela, acao] of [
    ['equipe/editar/', <EditarDaEquipe key="1" />, 'Ver equipe'], ['equipe/editar/?id=x', <EditarDaEquipe key="2" />, 'Ver equipe'],
    ['equipe/editar/?id=p3', <EditarDaEquipe key="3" />, 'Ver equipe'], ['clientes/pessoa/?cliente=c1', <EditarPessoa key="4" />, 'Ver cliente'],
    ['clientes/pessoa/?cliente=c1&id=x', <EditarPessoa key="5" />, 'Ver cliente'], ['clientes/pessoa/?cliente=c1&id=p2', <EditarPessoa key="6" />, 'Ver cliente'],
    ['clientes/pessoa/', <EditarPessoa key="7" />, 'Ver clientes'], ['clientes/pessoa-nova/', <NovaPessoa key="8" />, 'Ver clientes'],
  ] as const) {
    abrir(endereco, tela);
    expect(await screen.findByRole('link', { name: acao })).toBeInTheDocument();
    expect(screen.queryByLabelText('Nome')).toBeNull();
    cleanup();
  }
});

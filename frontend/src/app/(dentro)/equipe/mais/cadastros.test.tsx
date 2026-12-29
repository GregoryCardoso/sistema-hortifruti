// @vitest-environment jsdom
// Unidades e produtos dentro da moldura, com uma API falsa. O navegador simulado não tem `showModal` nem abre imagem.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { reduzirFoto } from '@/lib/foto';
import { trocarDeConta } from '@/lib/sessao';
import type { Produto, Unidade } from '@/types/api';
import EditarProduto from './produtos/editar/EditarProduto';
import ListaDeProdutos from './produtos/ListaDeProdutos';
import PaginaNovoProduto from './produtos/novo/page';
import EditarUnidade from './unidades/editar/EditarUnidade';
import PaginaNovaUnidade from './unidades/nova/page';
import ListaDeUnidades from './unidades/ListaDeUnidades';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));
vi.mock('@/lib/foto', async (original) => ({ ...(await original<object>()), reduzirFoto: vi.fn() }));

const TIO = { id: '1', nome: 'Tio', papel: 'admin' };
const caixa: Unidade = { id: 'u1', nome: 'Caixa', ativo: true, aceitaFracao: false };
const kg: Unidade = { id: 'u2', nome: 'Kg', ativo: true, aceitaFracao: true };
const vinculo = (u: Unidade, principal: boolean, conteudo: string | null = null) => ({ unidadeId: u.id, nome: u.nome, conteudo, principal, ativa: u.ativo });
const tomate: Produto = {
  id: 'p1', nome: 'Tomate', categoria: 'Legumes', fotoUrl: null, disponivel: true, ativo: true, versao: 3, unidades: [vinculo(caixa, true, '20 kg'), vinculo(kg, false)],
};
const rucula: Produto = { ...tomate, id: 'p2', nome: 'Rúcula', categoria: 'Folhas', disponivel: false, unidades: [vinculo(kg, true)] };
const velho: Produto = { ...tomate, id: 'p3', nome: 'Velho', categoria: null, ativo: false };

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const recusa = (status: number, code: string, message: string, field?: string) =>
  new Response(JSON.stringify({ success: false, error: { code, message, field } }), { status });
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));

type Resposta = () => Response | Promise<Response>;
let api: Record<string, Resposta>;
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
    'GET /sessao': () => ok({ usuario: TIO }),
    'GET /unidades': () => ok({ unidades: [caixa, kg] }),
    'GET /produtos': () => ok({ produtos: [rucula, tomate, velho] }),
    'GET /produtos/p1': () => ok({ produto: tomate }),
  };
  URL.createObjectURL = vi.fn(() => 'blob:foto');
  URL.revokeObjectURL = vi.fn();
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

let cliente: QueryClient;
function GuardarCliente() {
  const atual = useQueryClient();
  useEffect(() => void (cliente = atual), [atual]);
  return null;
}
const moldura = (conteudo: React.ReactNode) => (
  <>
    <GuardarCliente />
    <Area>{conteudo}</Area>
  </>
);
function abrir(endereco: string, conteudo: React.ReactNode) {
  window.history.replaceState(null, '', endereco);
  return render(moldura(conteudo), { wrapper: QueryProvider });
}
const botao = (name: string) => screen.getByRole('button', { name });
const digitar = (rotulo: string, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
const titulos = () => within(screen.getByRole('main')).getAllByRole('link').map((a) => a.querySelector('[class*=titulo]')?.textContent);
const escolherFoto = () => {
  const entrada = document.querySelector('input[type=file]') as HTMLInputElement;
  fireEvent.change(entrada, { target: { files: [new File(['x'], 'foto.jpg')] } });
};

test('lista: cartões, desativados no fim, busca sem acento que continua ao voltar, e ação acima do menu', async () => {
  const { rerender } = abrir('/equipe/mais/produtos/', <ListaDeProdutos />);
  expect(await screen.findByRole('link', { name: /Tomate/ })).toHaveTextContent('TomateLegumesCaixa (20 kg), Kg');
  expect(screen.getByRole('link', { name: /Rúcula/ })).toHaveTextContent('Em falta');
  expect(titulos()).toEqual(['Rúcula', 'Tomate', 'Velho']);
  expect(screen.getByRole('heading', { name: 'Desativados' })).toBeInTheDocument();
  expect(within(screen.getByRole('main')).queryByRole('link', { name: 'Novo produto' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Novo produto' })).toHaveAttribute('href', expect.stringContaining('/equipe/mais/produtos/novo'));
  expect(screen.getByRole('link', { name: 'Mais' })).toHaveAttribute('aria-current', 'true');

  digitar('Buscar produto', 'rucu');
  expect(titulos()).toEqual(['Rúcula']);
  rerender(moldura(<p>outra tela</p>));
  rerender(moldura(<ListaDeProdutos />));
  expect(await screen.findByLabelText('Buscar produto')).toHaveValue('rucu');
  digitar('Buscar produto', 'xuxu');
  expect(screen.getByText('Nenhum produto encontrado para “xuxu”.')).toBeInTheDocument();
});

test('lista: falha sem nada na memória, e falha com a lista na memória', async () => {
  api['GET /unidades'] = semRede;
  const { rerender } = abrir('/equipe/mais/unidades/', <ListaDeUnidades />);
  expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();
  api['GET /unidades'] = () => ok({ unidades: [caixa] });
  fireEvent.click(botao('Tentar de novo'));
  expect(await screen.findByRole('link', { name: 'Caixa' })).toBeInTheDocument();

  api['GET /unidades'] = semRede;
  rerender(moldura(<p>outra tela</p>));
  rerender(moldura(<ListaDeUnidades />));
  expect(await screen.findByText('Não foi possível atualizar. A lista pode estar antiga.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Caixa' })).toBeInTheDocument();
});

test('unidade: desativar pergunta, mostra o erro e devolve o foco; dando certo, avisa na lista até sair dela', async () => {
  window.history.replaceState(null, '', '/equipe/mais/unidades/editar/?id=u1');
  const { rerender } = abrir('/equipe/mais/unidades/editar/?id=u1', <EditarUnidade />);
  expect(await screen.findByLabelText('Nome da unidade')).toHaveAccessibleDescription('Pedidos e notas que já existem continuam com o nome antigo.');
  fireEvent.click(botao('Desativar unidade'));
  const pergunta = screen.getByRole('dialog', { name: 'Desativar Caixa?' });
  expect(within(pergunta).getByRole('button', { name: 'Voltar' })).toHaveFocus();
  api['PATCH /unidades/u1'] = () => recusa(409, 'UNIDADE_EM_USO', 'Tomate usa esta unidade.');
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Desativar' }));
  expect(await within(pergunta).findByRole('alert')).toHaveTextContent('Tomate usa esta unidade.');
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
  expect(botao('Desativar unidade')).toHaveFocus();

  api['PATCH /unidades/u1'] = () => ok({ unidade: { ...caixa, ativo: false } });
  fireEvent.click(botao('Desativar unidade'));
  expect(within(pergunta).queryByRole('alert')).toBeNull();
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Desativar' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/mais/unidades/'));
  expect(corpoDe('PATCH')).toEqual({ ativo: false });

  const regiao = screen.getByRole('status');
  window.history.replaceState(null, '', '/equipe/mais/unidades/');
  rerender(moldura(<ListaDeUnidades />));
  await waitFor(() => expect(regiao).toHaveTextContent('Unidade desativada.'));
  window.history.replaceState(null, '', '/equipe/mais/');
  rerender(moldura(<p>x</p>));
  await waitFor(() => expect(regiao).toBeEmptyDOMElement());
  window.history.replaceState(null, '', '/equipe/mais/unidades/');
  rerender(moldura(<ListaDeUnidades />));
  expect(await screen.findByRole('link', { name: 'Caixa' })).toBeInTheDocument();
  expect(regiao).toBeEmptyDOMElement();
});

test('RN57: só a Kg diz que aceita quantidade quebrada, na lista e ao editar, sem controle para mudar', async () => {
  abrir('/equipe/mais/unidades/', <ListaDeUnidades />);
  expect(await screen.findByRole('link', { name: /Kg/ })).toHaveTextContent('KgAceita quantidade quebrada, como 2,5.');
  expect(screen.getByRole('link', { name: 'Caixa' })).toHaveTextContent(/^Caixa$/);
  cleanup();
  window.history.replaceState(null, '', '/equipe/mais/unidades/editar/?id=u2');
  abrir('/equipe/mais/unidades/editar/?id=u2', <EditarUnidade />);
  expect(await screen.findByLabelText('Nome da unidade')).toHaveAccessibleDescription(
    'Pedidos e notas que já existem continuam com o nome antigo. Use só para quilo, mesmo se mudar o nome.'
  );
  expect(screen.getByText('Aceita quantidade quebrada, como 2,5.')).toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('produto novo: a principal acompanha as marcas, e a foto que falha não cria outro produto', async () => {
  abrir('/equipe/mais/produtos/novo/', <PaginaNovoProduto />);
  await screen.findByLabelText('Nome do produto');
  digitar('Nome do produto', 'Uva');
  fireEvent.click(screen.getByLabelText('Kg'));
  expect(screen.queryByLabelText('Unidade principal')).toBeNull();
  fireEvent.click(screen.getByLabelText('Caixa'));
  expect(screen.getByLabelText('Unidade principal')).toHaveValue('u2');
  digitar('Conteúdo: Caixa (opcional)', '8 kg');
  // Desmarcar a principal passa para a que sobrou, e marcar de novo mantém o texto.
  fireEvent.click(screen.getByLabelText('Kg'));
  fireEvent.click(screen.getByLabelText('Kg'));
  expect(screen.getByLabelText('Unidade principal')).toHaveValue('u1');
  fireEvent.click(screen.getByLabelText('Em falta'));

  fireEvent.change(screen.getByLabelText('Categoria (opcional)'), { target: { value: 'nova' } });
  fireEvent.click(botao('Salvar'));
  expect(screen.getByLabelText('Nome da nova categoria')).toHaveAccessibleDescription('Preencha este campo.');
  digitar('Nome da nova categoria', 'Frutas');

  vi.mocked(reduzirFoto).mockRejectedValueOnce(new Error('x'));
  escolherFoto();
  expect(await screen.findByText(/Este aparelho não abre esta foto/)).toBeInTheDocument();
  const foto = new Blob(['jpeg'], { type: 'image/jpeg' });
  vi.mocked(reduzirFoto).mockResolvedValueOnce(foto);
  escolherFoto();
  expect(await screen.findByAltText('Foto do produto')).toHaveAttribute('src', 'blob:foto');
  expect(chamadas('P')).toEqual([]);

  const uva = { ...tomate, id: 'p9', nome: 'Uva', versao: 1 };
  api['POST /produtos'] = () => ok({ produto: uva });
  api['PUT /produtos/p9/foto'] = semRede;
  fireEvent.click(botao('Salvar'));
  fireEvent.click(botao('Salvar'));
  expect(await screen.findByText('O produto foi salvo, mas a foto não foi enviada. Toque em Salvar para tentar de novo.')).toBeInTheDocument();
  expect(corpoDe('POST')).toEqual({
    nome: 'Uva', categoria: 'Frutas', disponivel: false,
    unidades: [{ unidadeId: 'u1', conteudo: '8 kg', principal: true }, { unidadeId: 'u2', conteudo: '', principal: false }],
  });

  api['PUT /produtos/p9'] = () => ok({ produto: { ...uva, versao: 2 } });
  api['PUT /produtos/p9/foto'] = () => ok({ produto: uva });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/mais/produtos/'));
  expect(chamadas('POST')).toHaveLength(1);
  expect(JSON.parse(chamadas('PUT /produtos/p9')[1][1].body as string).versao).toBe(1);
  expect(chamadas('PUT /produtos/p9/foto').at(-1)?.[1].body).toBe(foto);
});

test('editar: erro de campo recebe o foco sem perder o digitado, e "Ver como ficou" traz o produto de novo', async () => {
  abrir('/equipe/mais/produtos/editar/?id=p1', <EditarProduto />);
  expect(await screen.findByLabelText('Nome do produto')).toHaveValue('Tomate');
  expect(screen.getByLabelText('Categoria (opcional)')).toHaveDisplayValue('Legumes');
  digitar('Nome do produto', 'Rucula');
  api['PUT /produtos/p1'] = () => recusa(409, 'NOME_REPETIDO', 'Já existe um produto com este nome.', 'nome');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(screen.getByLabelText('Nome do produto')).toHaveFocus());
  expect(screen.getByLabelText('Nome do produto')).toHaveValue('Rucula');
  api['PUT /produtos/p1'] = () => recusa(409, 'UNIDADE_INATIVA', 'A unidade Kg está desativada.', 'unidades');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(screen.getByRole('group', { name: 'Unidades' })).toHaveFocus());
  expect(screen.getByRole('group', { name: 'Unidades' })).toHaveAccessibleDescription('A unidade Kg está desativada.');

  api['PUT /produtos/p1'] = () => recusa(409, 'PRODUTO_MUDOU', 'Este produto mudou.');
  api['GET /produtos/p1'] = () => ok({ produto: { ...tomate, nome: 'Tomate salada', versao: 4 } });
  fireEvent.click(botao('Salvar'));
  fireEvent.click(await screen.findByRole('button', { name: 'Ver como ficou' }));
  await waitFor(() => expect(screen.getByLabelText('Nome do produto')).toHaveValue('Tomate salada'));
  expect(screen.queryByRole('alert')).toBeNull();
  // Voltar para o app não busca de novo com o formulário aberto.
  const antes = chamadas('GET /produtos/p1').length;
  await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
  expect(chamadas('GET /produtos/p1')).toHaveLength(antes);
});

test('id que falta ou não existe, e nenhuma unidade ativa', async () => {
  abrir('/equipe/mais/produtos/editar/', <EditarProduto />);
  expect(await screen.findByText('Produto não encontrado.')).toBeInTheDocument();
  cleanup();
  api['GET /produtos/x'] = () => recusa(404, 'PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado.');
  abrir('/equipe/mais/produtos/editar/?id=x', <EditarProduto />);
  expect(await screen.findByRole('link', { name: 'Ver produtos' })).toBeInTheDocument();
  cleanup();
  abrir('/equipe/mais/unidades/editar/?id=x', <EditarUnidade />);
  expect(await screen.findByText('Unidade não encontrada.')).toBeInTheDocument();
  cleanup();
  api['GET /unidades'] = () => ok({ unidades: [{ ...caixa, ativo: false }] });
  abrir('/equipe/mais/produtos/novo/', <PaginaNovoProduto />);
  expect(await screen.findByText('Cadastre uma unidade antes, em Mais, Unidades.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
});

test('sessão que acabou, na lista ou ao salvar, consulta de novo quem entrou', async () => {
  abrir('/equipe/mais/unidades/editar/?id=u1', <EditarUnidade />);
  await screen.findByLabelText('Nome da unidade');
  const antes = chamadas('GET /sessao').length;
  api['PATCH /unidades/u1'] = () => recusa(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(chamadas('GET /sessao')).toHaveLength(antes + 1));
  cleanup();
  api['GET /unidades'] = () => recusa(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
  abrir('/equipe/mais/unidades/', <ListaDeUnidades />);
  await waitFor(() => expect(chamadas('GET /sessao')).toHaveLength(antes + 3));
});

// Resposta que só chega quando o teste manda.
function segurar() {
  let responder: (resposta: Response) => void = () => {};
  const espera = new Promise<Response>((resolve) => (responder = resolve));
  return { resposta: () => espera, responder };
}
const travado = (el: HTMLElement) => el.closest('[inert]') !== null;

test('enquanto salva, nada pode ser mudado; com erro, tudo volta com os dados e o foco no campo', async () => {
  abrir('/equipe/mais/produtos/editar/?id=p1', <EditarProduto />);
  await screen.findByLabelText('Nome do produto');
  digitar('Nome do produto', 'Tomate roxo');
  const presos = () => [screen.getByLabelText('Nome do produto'), screen.getByLabelText('Kg'), botao('Escolher foto'), botao('Desativar produto')];
  expect(presos().map(travado)).toEqual([false, false, false, false]);

  const envio = segurar();
  api['PUT /produtos/p1'] = envio.resposta;
  botao('Salvar').focus();
  fireEvent.click(botao('Salvar'));
  expect(presos().map(travado)).toEqual([true, true, true, true]);
  expect(travado(botao('Salvar'))).toBe(false);
  expect(botao('Salvar')).toHaveFocus();

  envio.responder(recusa(409, 'NOME_REPETIDO', 'Já existe um produto com este nome.', 'nome'));
  await waitFor(() => expect(screen.getByLabelText('Nome do produto')).toHaveFocus());
  expect(presos().map(travado)).toEqual([false, false, false, false]);
  expect(screen.getByLabelText('Nome do produto')).toHaveValue('Tomate roxo');
});

test('enquanto reativa, o formulário fica preso, na unidade e no produto', async () => {
  api['GET /unidades'] = () => ok({ unidades: [{ ...caixa, ativo: false }, kg] });
  api['GET /produtos/p1'] = () => ok({ produto: { ...tomate, ativo: false } });
  const casos = [
    ['/equipe/mais/unidades/editar/?id=u1', <EditarUnidade key="u" />, 'unidade', 'PATCH /unidades/u1'],
    ['/equipe/mais/produtos/editar/?id=p1', <EditarProduto key="p" />, 'produto', 'PATCH /produtos/p1'],
  ] as const;
  for (const [endereco, tela, coisa, chamada] of casos) {
    abrir(endereco, tela);
    const envio = segurar();
    api[chamada] = envio.resposta;
    fireEvent.click(await screen.findByRole('button', { name: `Reativar ${coisa}` }));
    expect(travado(botao('Salvar'))).toBe(true);
    expect(travado(botao(`Reativar ${coisa}`))).toBe(false);
    envio.responder(recusa(500, 'ERRO', 'Não deu.'));
    expect(await screen.findByText('Não deu.')).toBeInTheDocument();
    expect(travado(botao('Salvar'))).toBe(false);
    cleanup();
  }
});

test('enquanto salva a unidade, o nome e "Desativar" ficam presos', async () => {
  abrir('/equipe/mais/unidades/editar/?id=u1', <EditarUnidade />);
  await screen.findByLabelText('Nome da unidade');
  const envio = segurar();
  api['PATCH /unidades/u1'] = envio.resposta;
  // Enter no campo: o foco espera no botão e volta para onde estava.
  screen.getByLabelText('Nome da unidade').focus();
  fireEvent.click(botao('Salvar'));
  expect([screen.getByLabelText('Nome da unidade'), botao('Desativar unidade')].map(travado)).toEqual([true, true]);
  expect(botao('Salvar')).toHaveFocus();
  envio.responder(recusa(500, 'ERRO', 'Não deu.'));
  expect(await screen.findByText('Não deu.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByLabelText('Nome da unidade')).toHaveFocus());
});

test('abrir a foto segura só o "Salvar"', async () => {
  abrir('/equipe/mais/produtos/editar/?id=p1', <EditarProduto />);
  await screen.findByLabelText('Nome do produto');
  vi.mocked(reduzirFoto).mockReturnValueOnce(new Promise(() => {}));
  escolherFoto();
  expect(botao('Salvar')).toHaveAttribute('aria-disabled', 'true');
  expect(travado(screen.getByLabelText('Nome do produto'))).toBe(false);
});

test('edição sem foto: se a resposta do envio se perde, "Tirar foto do produto" apaga no servidor', async () => {
  abrir('/equipe/mais/produtos/editar/?id=p1', <EditarProduto />);
  await screen.findByLabelText('Nome do produto');
  const escolher = async () => {
    vi.mocked(reduzirFoto).mockResolvedValueOnce(new Blob(['jpeg'], { type: 'image/jpeg' }));
    escolherFoto();
    await screen.findByAltText('Foto do produto');
  };
  // Escolhida e tirada antes de enviar: não há o que apagar.
  await escolher();
  fireEvent.click(botao('Tirar foto do produto'));
  await escolher();
  api['PUT /produtos/p1'] = () => ok({ produto: { ...tomate, versao: 4 } });
  api['PUT /produtos/p1/foto'] = semRede;
  api['DELETE /produtos/p1/foto'] = () => ok({ produto: tomate });
  fireEvent.click(botao('Salvar'));
  await screen.findByText(/a foto não foi enviada/);
  fireEvent.click(botao('Tirar foto do produto'));
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/mais/produtos/'));
  expect(chamadas('DELETE /produtos/p1/foto')).toHaveLength(1);
});

test('"Ver como ficou" que falha avisa junto do botão e mantém o digitado', async () => {
  abrir('/equipe/mais/produtos/editar/?id=p1', <EditarProduto />);
  await screen.findByLabelText('Nome do produto');
  digitar('Nome do produto', 'Tomate roxo');
  api['PUT /produtos/p1'] = () => recusa(409, 'PRODUTO_MUDOU', 'Este produto mudou.');
  fireEvent.click(botao('Salvar'));
  const ver = await screen.findByRole('button', { name: 'Ver como ficou' });
  api['GET /produtos/p1'] = semRede;
  fireEvent.click(ver);
  const aviso = await screen.findByText(/Não foi possível ver como ficou\./);
  expect(aviso).toHaveTextContent('Não foi possível ver como ficou. Sem conexão com o sistema. Confira sua internet.');
  expect(aviso).toHaveAttribute('role', 'alert');
  expect(aviso.nextElementSibling).toBe(ver);
  expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
  expect(screen.getByLabelText('Nome do produto')).toHaveValue('Tomate roxo');

  api['GET /produtos/p1'] = () => ok({ produto: { ...tomate, nome: 'Tomate salada' } });
  fireEvent.click(ver);
  await waitFor(() => expect(screen.getByLabelText('Nome do produto')).toHaveValue('Tomate salada'));
});

test('os campos param no limite que a API aceita', async () => {
  abrir('/equipe/mais/produtos/editar/?id=p1', <EditarProduto />);
  await screen.findByLabelText('Nome do produto');
  fireEvent.change(screen.getByLabelText('Categoria (opcional)'), { target: { value: 'nova' } });
  const limites = ['Nome do produto', 'Nome da nova categoria', 'Conteúdo: Caixa (opcional)'].map((r) => (screen.getByLabelText(r) as HTMLInputElement).maxLength);
  expect(limites).toEqual([80, 40, 30]);
  cleanup();
  abrir('/equipe/mais/unidades/editar/?id=u1', <EditarUnidade />);
  expect(((await screen.findByLabelText('Nome da unidade')) as HTMLInputElement).maxLength).toBe(30);
});

type Tela = ReturnType<typeof abrir>;
// Sai para outra tela e abre a próxima, como pelo menu.
async function irPara({ rerender }: Tela, endereco: string, conteudo: React.ReactNode) {
  window.history.replaceState(null, '', '/equipe/mais/');
  rerender(moldura(<p>x</p>));
  // O formulário fechado sai da memória no instante seguinte.
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  window.history.replaceState(null, '', endereco);
  rerender(moldura(conteudo));
}
const avisoDeFalha = () => screen.findByRole('alert');

async function sairDaUnidadeSalvando() {
  const tela = abrir('/equipe/mais/unidades/nova/', <PaginaNovaUnidade key="1" />);
  await screen.findByLabelText('Nome da unidade');
  digitar('Nome da unidade', 'Fardo');
  const envio = segurar();
  api['POST /unidades'] = envio.resposta;
  fireEvent.click(botao('Salvar'));
  await irPara(tela, '/equipe/mais/unidades/nova/', <PaginaNovaUnidade key="2" />);
  digitar('Nome da unidade', 'Balde');
  screen.getByLabelText('Nome da unidade').focus();
  return { tela, envio };
}

test('saiu antes da resposta: o sucesso avisa sem trocar de tela nem mexer no formulário aberto depois', async () => {
  const { envio } = await sairDaUnidadeSalvando();
  await act(async () => envio.responder(ok({ unidade: { ...kg, nome: 'Fardo' } })));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('A unidade Fardo foi salva.'));
  expect(router.replace).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Nome da unidade')).toHaveValue('Balde');
  expect(screen.getByLabelText('Nome da unidade')).toHaveFocus();
});

test('saiu antes da falha: o aviso diz o que não foi salvo, não rouba o foco e fica até "Entendi"', async () => {
  const { tela, envio } = await sairDaUnidadeSalvando();
  await act(async () => envio.responder(recusa(409, 'NOME_REPETIDO', 'Já existe uma unidade com este nome.', 'nome')));
  expect(await avisoDeFalha()).toHaveTextContent('A unidade Fardo não foi salva. Já existe uma unidade com este nome.');
  expect(screen.getByLabelText('Nome da unidade')).toHaveFocus();
  expect(screen.getByLabelText('Nome da unidade')).toHaveValue('Balde');
  expect(router.replace).not.toHaveBeenCalled();
  await irPara(tela, '/equipe/mais/unidades/', <ListaDeUnidades />);
  expect(await avisoDeFalha()).toHaveTextContent('A unidade Fardo não foi salva.');
  fireEvent.click(botao('Entendi'));
  await waitFor(() => expect(screen.queryByText(/Fardo/)).toBeNull());
});

test('saiu e a resposta se perdeu: o aviso não afirma o que não sabe', async () => {
  const { envio } = await sairDaUnidadeSalvando();
  await act(async () => envio.responder(semRede() as unknown as Response));
  expect(await avisoDeFalha()).toHaveTextContent('Sem resposta do sistema. A unidade Fardo pode não ter sido salva. Confira na lista.');
});

test('trocar de conta descarta os avisos', async () => {
  const { envio } = await sairDaUnidadeSalvando();
  await act(async () => envio.responder(recusa(500, 'ERRO', 'Não deu.')));
  await avisoDeFalha();
  act(() => trocarDeConta(cliente, '/entrar/'));
  cleanup();
  abrir('/equipe/mais/unidades/nova/', <PaginaNovaUnidade />);
  await screen.findByLabelText('Nome da unidade');
  expect(screen.queryByText(/Fardo/)).toBeNull();
});

async function sairDoProdutoSalvando() {
  const tela = abrir('/equipe/mais/produtos/novo/', <PaginaNovoProduto key="1" />);
  await screen.findByLabelText('Nome do produto');
  digitar('Nome do produto', 'Uva');
  fireEvent.click(screen.getByLabelText('Kg'));
  vi.mocked(reduzirFoto).mockResolvedValueOnce(new Blob(['jpeg'], { type: 'image/jpeg' }));
  escolherFoto();
  await screen.findByAltText('Foto do produto');
  const dados = segurar();
  const foto = segurar();
  api['POST /produtos'] = dados.resposta;
  api['PUT /produtos/p9/foto'] = foto.resposta;
  fireEvent.click(botao('Salvar'));
  return { tela, dados, foto };
}
const uva: Produto = { ...tomate, id: 'p9', nome: 'Uva', versao: 1 };

test('saiu com o produto subindo: a foto ainda é enviada, e a lista aberta se atualiza no fim', async () => {
  const { tela, dados, foto } = await sairDoProdutoSalvando();
  await irPara(tela, '/equipe/mais/produtos/', <ListaDeProdutos />);
  await screen.findByRole('link', { name: /Tomate/ });
  api['GET /produtos'] = () => ok({ produtos: [tomate, uva] });
  await act(async () => dados.responder(ok({ produto: uva })));
  expect(await screen.findByRole('link', { name: /Uva/ })).toBeInTheDocument();
  expect(chamadas('PUT /produtos/p9/foto')).toHaveLength(1);
  api['GET /produtos'] = () => ok({ produtos: [tomate, { ...uva, fotoUrl: '/api/fotos/produtos/x.jpg' }] });
  await act(async () => foto.responder(ok({ produto: uva })));
  await waitFor(() => expect(document.querySelector('main img')).toHaveAttribute('src', '/api/fotos/produtos/x.jpg'));
  expect(screen.getByRole('status')).toHaveTextContent('O produto Uva foi salvo.');
  expect(router.replace).not.toHaveBeenCalled();
});

test('saiu e só a foto falhou: o aviso diz que o produto foi salvo', async () => {
  const { tela, dados, foto } = await sairDoProdutoSalvando();
  await irPara(tela, '/equipe/mais/produtos/novo/', <PaginaNovoProduto key="2" />);
  await screen.findByLabelText('Nome do produto');
  digitar('Nome do produto', 'Pera');
  await act(async () => dados.responder(ok({ produto: uva })));
  await act(async () => foto.responder(semRede() as unknown as Response));
  expect((await avisoDeFalha()).querySelector('p')).toHaveTextContent(/^O produto Uva foi salvo, mas a foto não foi enviada\.$/);
  expect(screen.getByLabelText('Nome do produto')).toHaveValue('Pera');
  expect(router.replace).not.toHaveBeenCalled();
});

test('saiu enquanto desativava: a mesma tela, com outro produto, continua aberta', async () => {
  const tela = abrir('/equipe/mais/produtos/editar/?id=p1', <EditarProduto />);
  await screen.findByLabelText('Nome do produto');
  const envio = segurar();
  api['PATCH /produtos/p1'] = envio.resposta;
  api['GET /produtos/p2'] = () => ok({ produto: rucula });
  fireEvent.click(botao('Desativar produto'));
  fireEvent.click(botao('Desativar'));
  // Só o `id` muda, sem passar por outra tela.
  window.history.replaceState(null, '', '/equipe/mais/produtos/editar/?id=p2');
  tela.rerender(moldura(<EditarProduto />));
  await waitFor(() => expect(screen.getByLabelText('Nome do produto')).toHaveValue('Rúcula'));
  digitar('Nome do produto', 'Rúcula nova');
  await act(async () => envio.responder(ok({ produto: { ...tomate, ativo: false } })));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('O produto Tomate foi desativado.'));
  expect(router.replace).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Nome do produto')).toHaveValue('Rúcula nova');
});

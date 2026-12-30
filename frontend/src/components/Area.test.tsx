// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Conta from '@/app/(dentro)/conta/Conta';
import PaginaInicial from '@/app/page';
import QueryProvider from '@/components/QueryProvider';
import { useAviso, useFalhas } from '@/lib/memoria';
import { abrirDoZero } from '@/lib/navegar';
import Area from './Area';
import TrocaDeConta from './TrocaDeConta';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => window.location.pathname }));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const ANA = { id: '1', nome: 'Ana', papel: 'funcionario' };
const responder = (usuario: unknown) => new Response(JSON.stringify({ success: true, data: { usuario } }), { status: 200 });
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
const SEM_CONEXAO = 'Sem conexão com o sistema. Confira sua internet.';
const guardar = (usuario = ANA) => localStorage.setItem('quem-entrou', JSON.stringify({ usuario, em: Date.now() }));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fetchMock.mockReset();
});

function abrir(endereco: string, conteudo = <p>Conteúdo</p>) {
  window.history.replaceState(null, '', endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const itens = () => within(screen.getByRole('navigation', { name: 'Menu' })).getAllByRole('link');

test('mostra título, conteúdo e o menu do perfil, com a tela atual marcada', async () => {
  fetchMock.mockResolvedValue(responder(ANA));
  abrir('/equipe/coleta/');
  expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument();
  expect(await screen.findByRole('heading', { level: 1, name: 'Coleta' })).toBeInTheDocument();
  expect(itens().map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
    ['Hoje', null], ['Coleta', 'page'], ['Entregas', null], ['Receber', null],
  ]);
  expect(screen.queryByRole('link', { name: 'Voltar' })).not.toBeInTheDocument();
  expect(document.body).toHaveFocus();
});

test('dentro de Mais, o item Mais fica marcado e há "Voltar"', async () => {
  fetchMock.mockResolvedValue(responder({ ...ANA, papel: 'admin' }));
  abrir('/equipe/mais/precos/');
  expect(await screen.findByRole('link', { name: 'Voltar' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/mais\/?$/));
  expect(screen.getByRole('link', { name: 'Mais' })).toHaveAttribute('aria-current', 'true');
});

test('"Voltar" leva ao cliente que está no endereço; sem ele, à tela de cima', async () => {
  fetchMock.mockImplementation(async () => responder({ ...ANA, papel: 'admin' }));
  abrir('/equipe/mais/clientes/endereco/?cliente=a%26b&id=e1');
  const voltar = await screen.findByRole('link', { name: 'Voltar' });
  // Só o `id` muda, sem a tela ser montada de novo: vale o endereço do momento do toque.
  fireEvent.click(voltar);
  window.history.replaceState(null, '', '/equipe/mais/clientes/endereco/?cliente=c2&id=e2');
  fireEvent.click(voltar);
  expect(router.push.mock.calls).toEqual([['/equipe/mais/clientes/ver/?id=a%26b'], ['/equipe/mais/clientes/ver/?id=c2']]);
  window.history.replaceState(null, '', '/equipe/mais/clientes/endereco/');
  // O navegador simulado não sabe abrir outra página.
  window.addEventListener('click', (event) => event.preventDefault(), { once: true });
  fireEvent.click(voltar);
  expect(router.push).toHaveBeenCalledTimes(2);
  expect(voltar).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/mais\/clientes\/ver\/?$/));
});

test('ao trocar de tela, o foco vai para o título', async () => {
  fetchMock.mockImplementation(async () => responder(ANA));
  const { rerender } = abrir('/equipe/hoje/');
  await screen.findByRole('heading', { name: 'Hoje' });
  window.history.replaceState(null, '', '/equipe/coleta/');
  rerender(<Area>x</Area>);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Coleta' })).toHaveFocus());
});

test.each(['/equipe/mais/financeiro/', '/cliente/inicio/', '/equipe/outra/'])('%s não é do funcionário: nada aparece e vai para Hoje', async (endereco) => {
  fetchMock.mockResolvedValue(responder(ANA));
  abrir(endereco);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
  expect(screen.getByText('Verificando o sistema...')).toBeInTheDocument();
  expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

test('admin em /equipe/hoje/, também sem internet: vai uma vez para Pedidos, que abre', async () => {
  const admin = { ...ANA, papel: 'admin' };
  for (const responde of [async () => responder(admin), semRede]) {
    guardar(admin);
    fetchMock.mockImplementation(responde);
    const { rerender } = abrir('/equipe/hoje/');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedidos/'));
    expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument();
    window.history.replaceState(null, '', '/equipe/pedidos/');
    rerender(<Area><p>Conteúdo</p></Area>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedidos' })).toBeInTheDocument();
    expect(screen.getByText('Conteúdo')).toBeInTheDocument();
    expect(router.replace).toHaveBeenCalledTimes(1);
    cleanup();
    router.replace.mockClear();
  }
});

test.each([['admin', 'Pedidos', '/equipe/pedidos/'], ['funcionario', 'Hoje', '/equipe/hoje/']])('criar pedido, %s: "Voltar" e o menu são de %s', async (papel, nome, caminho) => {
  fetchMock.mockResolvedValue(responder({ ...ANA, papel }));
  abrir('/equipe/hoje/pedir/');
  expect((await screen.findByRole('link', { name: 'Voltar' })).getAttribute('href')!.replace(/\/?$/, '/')).toBe(caminho);
  expect(itens().filter((a) => a.hasAttribute('aria-current')).map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([[nome, 'true']]);
});

test('o aviso que vem com a tela fica em cima; o que chega depois, na mesma tela, fica embaixo, e o lugar do primeiro continua', async () => {
  fetchMock.mockImplementation(async () => responder(ANA));
  function Avisar() {
    const { avisar } = useAviso();
    return (
      <>
        <button onClick={() => avisar({ texto: 'Primeiro.', tela: '/equipe/coleta/' })}>Primeiro</button>
        <button onClick={() => avisar({ texto: 'Segundo.', tela: null })}>Segundo</button>
      </>
    );
  }
  const { rerender } = abrir('/equipe/hoje/', <Avisar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Primeiro' }));
  expect(screen.queryByText('Primeiro.')).not.toBeInTheDocument();
  window.history.replaceState(null, '', '/equipe/coleta/');
  rerender(<Area><Avisar /></Area>);
  expect((await screen.findByText('Primeiro.')).closest('[data-faixas]')).toBeNull();
  expect(screen.getByText('Primeiro.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Segundo' }));
  expect((await screen.findByText('Segundo.')).closest('[data-faixas]')).toBeInTheDocument();
  expect(screen.getByRole('status')).toContainElement(screen.getByText('Segundo.'));
  expect(screen.getByText('Primeiro.')).not.toBeVisible();
});

test('o aviso sem tela, já visto em uma, não aparece nem guarda lugar na seguinte', async () => {
  fetchMock.mockImplementation(async () => responder(ANA));
  function Avisar() {
    const { avisar } = useAviso();
    return <button onClick={() => avisar({ texto: 'De fora.', tela: null })}>Avisar</button>;
  }
  const { rerender } = abrir('/equipe/hoje/', <Avisar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Avisar' }));
  expect(await screen.findByText('De fora.')).toBeVisible();
  window.history.replaceState(null, '', '/equipe/coleta/');
  rerender(<Area>x</Area>);
  await screen.findByRole('heading', { name: 'Coleta' });
  expect(screen.queryByText('De fora.')).toBeNull();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

test('embaixo, um aviso por vez: a falha que pede "Entendi" vem antes da conexão, que vem antes do aviso de sucesso', async () => {
  guardar();
  fetchMock.mockImplementation(semRede);
  function Avisar() {
    const { avisar } = useAviso();
    const { avisarFalha } = useFalhas();
    return <button onClick={() => (avisar({ texto: 'Salvo.', tela: null }), avisarFalha('Não foi salvo.'))}>Avisar</button>;
  }
  const { container } = abrir('/equipe/hoje/', <Avisar />);
  const embaixo = () => [...container.querySelectorAll('[data-faixas]')].map((el) => el.textContent);
  await waitFor(() => expect(embaixo()).toEqual([`${SEM_CONEXAO}Tentar de novo`]));
  fireEvent.click(screen.getByRole('button', { name: 'Avisar' }));
  await waitFor(() => expect(embaixo()).toEqual(['Não foi salvo.Entendi']));
  expect(screen.getByRole('alert')).toHaveTextContent('Não foi salvo.');
  fireEvent.click(screen.getByRole('button', { name: 'Entendi' }));
  await waitFor(() => expect(embaixo()).toEqual([`${SEM_CONEXAO}Tentar de novo`]));
  fetchMock.mockImplementation(async () => responder(ANA));
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await waitFor(() => expect(embaixo()).toEqual(['Salvo.']));
});

test('sem sessão, vai para Entrar com o endereço para voltar', async () => {
  guardar();
  fetchMock.mockResolvedValue(responder(null));
  abrir('/cliente/notas/?id=5');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/entrar/?voltar=%2Fcliente%2Fnotas%2F%3Fid%3D5'));
  expect(localStorage.length).toBe(0);
});

test('sem internet abre com o guardado e a faixa, que some sozinha quando a internet volta', async () => {
  guardar();
  fetchMock.mockImplementation(semRede);
  abrir('/equipe/hoje/');
  // A região já está na página, vazia, antes do aviso.
  const regiao = screen.getByRole('status');
  expect(regiao).toBeEmptyDOMElement();
  await waitFor(() => expect(regiao).toHaveTextContent(SEM_CONEXAO));
  expect(screen.getByRole('status')).toBe(regiao);
  expect(itens()).toHaveLength(4);

  // Enquanto tenta de novo, nem o menu nem a faixa piscam.
  let recusar: (err: Error) => void = () => {};
  fetchMock.mockReturnValueOnce(new Promise((_, reject) => (recusar = reject)));
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('status')).toHaveTextContent(SEM_CONEXAO);
  expect(itens()).toHaveLength(4);
  await act(async () => recusar(new TypeError('Failed to fetch')));

  fetchMock.mockImplementation(async () => responder(ANA));
  act(() => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
  expect(screen.getByText('Conteúdo')).toBeInTheDocument();
});

test('vindo de "/" já sem internet, a região do aviso também entra vazia', async () => {
  guardar();
  fetchMock.mockImplementation(semRede);
  const { rerender } = render(<PaginaInicial />, { wrapper: QueryProvider });
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/'));
  window.history.replaceState(null, '', '/equipe/hoje/');
  rerender(<Area>x</Area>);
  expect(itens()).toHaveLength(4);
  const regiao = screen.getByRole('status');
  expect(regiao).toBeEmptyDOMElement();
  await waitFor(() => expect(regiao).toHaveTextContent(SEM_CONEXAO));
});

test('aberto já sem internet: quando ela volta, consulta de novo e a faixa some', async () => {
  const semInternet = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  guardar();
  fetchMock.mockImplementation(semRede);
  abrir('/equipe/hoje/');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(SEM_CONEXAO));
  fetchMock.mockImplementation(async () => responder(ANA));
  semInternet.mockReturnValue(true);
  // Só o evento do navegador, sem mexer no React Query.
  act(() => void window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('servidor fora do ar que volta: tenta sozinho a cada 20 s, só com a tela visível, sem piscar, e para quando dá certo', async () => {
  vi.useFakeTimers();
  guardar();
  fetchMock.mockImplementation(semRede);
  window.history.replaceState(null, '', '/equipe/hoje/');
  const { container } = render(<><TrocaDeConta /><Area>x</Area></>, { wrapper: QueryProvider });
  const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await passar(200);
  const aviso = container.innerHTML;
  expect(aviso).toContain(SEM_CONEXAO);

  // A tentativa fica um tempo em andamento e falha: a página não muda nada.
  const vistos = new Set<string>();
  const observador = new MutationObserver(() => vistos.add(container.innerHTML));
  observador.observe(container, { subtree: true, childList: true, characterData: true, attributes: true });
  fetchMock.mockImplementationOnce(() => new Promise((_, recusar) => setTimeout(() => recusar(new TypeError('x')), 1000)));
  await passar(21_500);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect([...vistos].filter((html) => html !== aviso)).toEqual([]);
  observador.disconnect();

  act(() => focusManager.setFocused(false));
  await passar(60_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  fetchMock.mockImplementation(async () => responder(ANA));
  act(() => focusManager.setFocused(true));
  await passar(20_000);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  const total = fetchMock.mock.calls.length;
  await passar(120_000);
  expect(fetchMock).toHaveBeenCalledTimes(total);
});

test('não consulta sozinho enquanto a pessoa está saindo', async () => {
  vi.useFakeTimers();
  guardar();
  fetchMock.mockImplementation(semRede);
  window.history.replaceState(null, '', '/conta/');
  render(<><TrocaDeConta /><Area><Conta /></Area></>, { wrapper: QueryProvider });
  const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const consultas = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'GET').length;
  await passar(15_000);
  const antes = consultas();
  let recusar: (err: Error) => void = () => {};
  fetchMock.mockReturnValueOnce(new Promise((_, r) => (recusar = r)));
  fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
  await passar(10_000);
  expect(consultas()).toBe(antes);
  recusar(new TypeError('Failed to fetch'));
  // Falhou: volta a tentar.
  await passar(20_000);
  expect(consultas()).toBe(antes + 1);
});

test('servidor mudo: se a saída falhar, a faixa aparece, o aviso fica e o app percebe quando o servidor volta sem sessão', async () => {
  vi.useFakeTimers();
  guardar();
  // Não responde, mas aceita o cancelamento, como o fetch de verdade.
  fetchMock.mockImplementation(
    (_, init) => new Promise((_resolver, recusar) => init?.signal?.addEventListener('abort', () => recusar(new DOMException('x', 'AbortError'))))
  );
  window.history.replaceState(null, '', '/conta/');
  render(<><TrocaDeConta /><Area><Conta /></Area></>, { wrapper: QueryProvider });
  const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await passar(3100);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
  // 15 s até a saída desistir.
  await passar(15_100);
  expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível sair.');
  expect(screen.getByRole('status')).toHaveTextContent(SEM_CONEXAO);
  // Mais 35 s: a tentativa sozinha também fica sem resposta.
  await passar(35_100);
  expect(screen.getByRole('status')).toHaveTextContent(SEM_CONEXAO);
  expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível sair.');

  fetchMock.mockImplementation(async () => responder(null));
  await passar(20_100);
  expect(abrirDoZero).toHaveBeenCalledWith('/');
  expect(screen.queryByText('Ana')).not.toBeInTheDocument();
  expect(localStorage.length).toBe(0);
});

test('sem internet e sem ninguém guardado, a tela inteira avisa', async () => {
  fetchMock.mockImplementation(semRede);
  abrir('/equipe/hoje/');
  expect(await screen.findByText(SEM_CONEXAO)).toBeInTheDocument();
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

test('servidor que não responde: em 3 segundos abre com o guardado, sem faixa', async () => {
  vi.useFakeTimers();
  guardar();
  fetchMock.mockReturnValue(new Promise(() => {}));
  abrir('/equipe/hoje/');
  await act(() => vi.advanceTimersByTimeAsync(2900));
  expect(screen.getByText('Verificando o sistema...')).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(itens()).toHaveLength(4);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

test('papel guardado antigo: a resposta corrige e encaminha', async () => {
  vi.useFakeTimers();
  guardar({ ...ANA, papel: 'admin' });
  let soltar: (response: Response) => void = () => {};
  fetchMock.mockReturnValue(new Promise((resolve) => (soltar = resolve)));
  abrir('/equipe/mais/');
  await act(() => vi.advanceTimersByTimeAsync(3100));
  expect(screen.getByRole('heading', { name: 'Mais' })).toBeInTheDocument();
  soltar(responder(ANA));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.queryByRole('heading', { name: 'Mais' })).not.toBeInTheDocument();
  expect(router.replace).toHaveBeenCalledWith('/equipe/hoje/');
});

test('Conta: falha ao sair avisa e mantém dentro; sucesso esquece a pessoa e recomeça em /entrar', async () => {
  fetchMock.mockResolvedValueOnce(responder(ANA));
  abrir('/conta/', <Conta />);
  const botao = await screen.findByRole('button', { name: 'Sair' });
  expect(screen.getByText('Funcionário')).toBeInTheDocument();
  fetchMock.mockImplementationOnce(semRede);
  fireEvent.click(botao);
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível sair. Confira sua internet e tente de novo.');
  expect(screen.getByText('Ana')).toBeInTheDocument();
  expect(localStorage.length).toBe(1);
  expect(abrirDoZero).not.toHaveBeenCalled();

  fetchMock.mockResolvedValueOnce(responder(null));
  fireEvent.click(botao);
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/entrar/'));
  expect(localStorage.length).toBe(0);
});

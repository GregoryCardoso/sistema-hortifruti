// @vitest-environment jsdom
// Montar, revisar, enviar e ver o pedido, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Conta from '@/app/(dentro)/conta/Conta';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { abrirDoZero } from '@/lib/navegar';
import type { Pedido, ProdutoDoCatalogo } from '@/types/api';
import Catalogo from './catalogo/Catalogo';
import RevisarPedido from './catalogo/revisar/RevisarPedido';
import ListaDePedidos from './pedidos/ListaDePedidos';
import VerPedido from './pedidos/ver/VerPedido';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const ANA = { id: 'a', nome: 'Ana', papel: 'cliente' };
const catalogo = (precoDaCaixa = 7500): ProdutoDoCatalogo[] => [
  { id: 't', nome: 'Tomate', categoria: null, fotoUrl: null, disponivel: true, unidades: [
    { produtoUnidadeId: 'cx', nome: 'Caixa', conteudo: '20 kg', aceitaFracao: false, precoCentavos: precoDaCaixa },
    { produtoUnidadeId: 'kg', nome: 'Kg', conteudo: null, aceitaFracao: true, precoCentavos: 450 },
  ] },
  { id: 'r', nome: 'Rúcula', categoria: null, fotoUrl: null, disponivel: true, unidades: [{ produtoUnidadeId: 'ru', nome: 'Molho', conteudo: null, aceitaFracao: false, precoCentavos: null }] },
];
const OPCOES = {
  datas: [{ data: '2026-12-28', pedirAte: '2026-12-27T21:00:00.000Z' }, { data: '2026-12-29', pedirAte: '2026-12-28T21:00:00.000Z' }],
  enderecos: [{ id: 'e1', descricao: 'Rua 1', referencia: 'Portão azul' }],
};
// O que todo item do catálogo traz a mais: nada escrito à mão.
const DO_CATALOGO = { situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false } as const;
const PEDIDO: Pedido = {
  id: 'p1', criadoEm: '2026-12-27T18:00:00.000Z', dataEntrega: '2026-12-28', endereco: 'Rua 1', notaNumero: 152, situacao: 'aberta', pelaEquipe: false, quantosItens: 2, totalCentavos: 1125,
  itensSemPreco: 1, observacao: 'Sem folha murcha', versao: 1, outrosPedidos: [{ id: 'p0', criadoEm: '2026-12-27T17:00:00.000Z' }],
  podeAlterar: false, alterarAte: '2026-12-27T21:00:00.000Z', dataMudou: null, motivoCancelamento: null, notaId: null, entregueEm: null, fotos: [],
  itens: [
    { id: 'i1', produtoUnidadeId: 'ru', nome: 'Rúcula', unidade: 'Molho', conteudo: null, aceitaFracao: false, quantidadePedida: 3, quantidade: 3, precoCentavos: null, subtotalCentavos: null, mudancas: [], ...DO_CATALOGO },
    { id: 'i2', produtoUnidadeId: 'kg', nome: 'Tomate', unidade: 'Kg', conteudo: null, aceitaFracao: true, quantidadePedida: 2.5, quantidade: 2.5, precoCentavos: 450, subtotalCentavos: 1125, mudancas: [], ...DO_CATALOGO },
  ],
};

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  api = {
    'GET /api/sessao': () => ok({ usuario: ANA }), 'GET /api/catalogo': () => ok({ produtos: catalogo() }), 'GET /api/opcoes-de-entrega': () => ok(OPCOES),
    'POST /api/pedidos': () => ok({ pedido: PEDIDO, repetido: false }), 'GET /api/pedidos': () => ok({ pedidos: [] }), 'GET /api/pedidos/p1': () => ok({ pedido: PEDIDO }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const REVISAR = '/cliente/catalogo/revisar/';
function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const item = (produtoUnidadeId: string, quantidade: number, nome = 'Tomate', unidade = 'Caixa') => ({ produtoUnidadeId, quantidade, nome, unidade });
const BASE = { id: 'r1', dataEntrega: null, enderecoId: null, observacao: '', itens: [item('cx', 2)], digitados: [], tentado: false, mudou: false };
const guardar = (dados: object = {}, extra: object = {}) =>
  localStorage.setItem('rascunho', JSON.stringify({ usuarioId: 'a', em: Date.now(), ...extra, valor: { ...BASE, ...dados } }));
const salvo = () => JSON.parse(localStorage.getItem('rascunho') ?? 'null');
const botao = (name: string | RegExp) => screen.getByRole('button', { name });
const campo = (nome: string) => screen.getByLabelText(`Quantidade de ${nome}`) as HTMLInputElement;
const digitar = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const enviados = () =>
  vi.mocked(fetch).mock.calls.filter(([url, opcoes]) => url === '/api/pedidos' && opcoes?.method === 'POST').map(([, opcoes]) => JSON.parse(opcoes!.body as string));
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
async function revisar(dados?: object) {
  guardar(dados);
  abrir(<RevisarPedido />, REVISAR);
  await screen.findByRole('button', { name: 'Enviar pedido' });
}
const enviar = () => fireEvent.click(botao('Enviar pedido'));

test('catálogo: − , campo e + seguem a tabela de Kg, e a ação conta os itens', async () => {
  abrir(<Catalogo />, '/cliente/catalogo/');
  await screen.findByText('Rúcula');
  expect(screen.queryByRole('link', { name: /Revisar/ })).toBeNull();
  expect([campo('Tomate, Kg').inputMode, campo('Tomate, Caixa').inputMode]).toEqual(['decimal', 'numeric']);
  const kg = campo('Tomate, Kg');
  fireEvent.click(botao('Diminuir Tomate, Kg'));
  expect(salvo()).toBeNull();
  fireEvent.click(botao('Aumentar Tomate, Kg'));
  await waitFor(() => expect(kg).toHaveValue('1'));
  expect(screen.getByRole('link', { name: 'Revisar pedido (1 item)' })).toHaveAttribute('href', expect.stringContaining('/cliente/catalogo/revisar'));
  digitar(kg, '2,5');
  await waitFor(() => expect(salvo().valor.itens[0].quantidade).toBe(2.5));
  fireEvent.click(botao('Aumentar Tomate, Kg'));
  await waitFor(() => expect(kg).toHaveValue('3,5'));
  digitar(kg, '1.500');
  fireEvent.blur(kg);
  await waitFor(() => expect(kg).toHaveValue('1,5'));
  digitar(kg, '0,5');
  fireEvent.blur(kg);
  await waitFor(() => expect(kg).toHaveValue('0,5'));
  fireEvent.click(botao('Diminuir Tomate, Kg'));
  await waitFor(() => expect(kg).toHaveValue(''));
  expect(salvo()).toBeNull();

  const caixa = campo('Tomate, Caixa');
  digitar(caixa, '2,0');
  fireEvent.blur(caixa);
  await waitFor(() => expect(caixa).toHaveValue('2'));
  fireEvent.click(botao('Aumentar Rúcula, Molho'));
  expect(await screen.findByRole('link', { name: 'Revisar pedido (2 itens)' })).toBeInTheDocument();
});

test('catálogo: quantidade errada mostra o que fazer, guarda a última certa e não deixa revisar', async () => {
  guardar();
  abrir(<Catalogo />, '/cliente/catalogo/');
  const caixa = await screen.findByLabelText('Quantidade de Tomate, Caixa');
  for (const errado of ['2,5', '1.500', '0', '', 'dois', '-1']) {
    digitar(caixa, errado);
    fireEvent.blur(caixa);
    await waitFor(() => expect(caixa).toHaveAccessibleDescription('Use um número inteiro, como 2.'));
    expect(caixa).toHaveValue(errado);
    expect(salvo().valor.itens[0].quantidade).toBe(2);
    expect(fireEvent.click(screen.getByRole('link', { name: 'Revisar pedido (1 item)' }))).toBe(false);
    expect(caixa).toHaveFocus();
  }
  digitar(caixa, '');
  fireEvent.click(botao('Aumentar Tomate, Caixa'));
  await waitFor(() => expect(caixa).toHaveValue('1'));
  expect(caixa).not.toHaveAttribute('aria-invalid');
  const kg = campo('Tomate, Kg');
  digitar(kg, '0,');
  expect(kg).not.toHaveAttribute('aria-invalid');
  fireEvent.blur(kg);
  await waitFor(() => expect(kg).toHaveAccessibleDescription('Use um número maior que zero, com até 3 casas, como 2,5.'));
});

test('quantidade errada continua errada com a busca, ao trocar de tela e em Revisar; "Revisar" mostra o campo', async () => {
  guardar();
  const { rerender } = abrir(<Catalogo />, '/cliente/catalogo/');
  digitar(await screen.findByLabelText('Quantidade de Tomate, Caixa'), '25,5');
  const buscar = (value: string) => digitar(screen.getByLabelText('Buscar produto'), value);
  buscar('rucula');
  expect(screen.queryByLabelText('Quantidade de Tomate, Caixa')).toBeNull();
  expect(fireEvent.click(screen.getByRole('link', { name: 'Revisar pedido (1 item)' }))).toBe(false);
  const errado = async () => {
    const caixa = await screen.findByLabelText('Quantidade de Tomate, Caixa');
    expect(caixa).toHaveValue('25,5');
    expect(caixa).toHaveAccessibleDescription('Use um número inteiro, como 2.');
    return caixa;
  };
  const caixaErrada = await errado();
  await waitFor(() => expect(caixaErrada).toHaveFocus());
  expect(screen.getByLabelText('Buscar produto')).toHaveValue('');

  // Pelo menu, e de volta.
  rerender(<Area><p>outra tela</p></Area>);
  rerender(<Area><Catalogo /></Area>);
  await errado();
  rerender(<Area><p>outra tela</p></Area>);
  window.history.replaceState(null, '', REVISAR);
  rerender(<Area><RevisarPedido /></Area>);
  await screen.findByRole('button', { name: 'Enviar pedido' });
  await errado();
  enviar();
  expect(enviados()).toEqual([]);
  digitar(await errado(), '3');
  await waitFor(() => expect(salvo().valor.itens[0].quantidade).toBe(3));
  rerender(<Area><p>outra tela</p></Area>);
  rerender(<Area><Catalogo /></Area>);
  await waitFor(() => expect(campo('Tomate, Caixa')).toHaveValue('3'));
  expect(fireEvent.click(screen.getByRole('link', { name: 'Revisar pedido (1 item)' }))).toBe(true);
});

test('quantidade errada de produto que ficou em falta não prende o pedido', async () => {
  guardar({ itens: [item('ru', 1, 'Rúcula', 'Molho')] });
  const { rerender } = abrir(<Catalogo />, '/cliente/catalogo/');
  digitar(await screen.findByLabelText('Quantidade de Tomate, Caixa'), '2,5');
  rerender(<Area><p>outra tela</p></Area>);
  api['GET /api/catalogo'] = () => ok({ produtos: catalogo().map((p) => (p.id === 't' ? { ...p, disponivel: false } : p)) });
  rerender(<Area><Catalogo /></Area>);
  await screen.findByText('Em falta');
  expect(fireEvent.click(screen.getByRole('link', { name: 'Revisar pedido (1 item)' }))).toBe(true);
});

test('revisar: vazio leva ao catálogo', async () => {
  abrir(<RevisarPedido />, REVISAR);
  expect(await screen.findByText('Seu pedido está vazio.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ver catálogo' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Enviar pedido' })).toBeNull();
});

test('revisar: data e endereço já escolhidos, subtotais, total e envio com o que a pessoa viu', async () => {
  await revisar({ itens: [item('cx', 3), item('kg', 2.5, 'Tomate', 'Kg'), item('ru', 1, 'Rúcula', 'Molho')] });
  const data = screen.getByLabelText('Data da entrega');
  await waitFor(() => expect(data).toHaveValue('2026-12-28'));
  expect(within(data).getAllByRole('option').map((o) => o.textContent)).toEqual(['segunda, 28/12', 'terça, 29/12']);
  expect(data).toHaveAccessibleDescription('Peça até domingo, 27/12, 18:00.');
  await waitFor(() => expect(screen.getByLabelText('Endereço')).toHaveValue('e1'));
  expect(texto()).toContain('R$ 225,00');
  expect(texto()).toContain('R$ 11,25');
  expect(texto()).toContain('Total até agora R$ 236,251 item com preço a confirmar');
  fireEvent.click(botao('Tirar Rúcula, Molho'));
  await waitFor(() => expect(texto()).toContain('Total R$ 236,25'));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Itens' })).toHaveFocus());
  digitar(screen.getByLabelText('Observação (opcional)'), 'Sem folha murcha');
  enviar();
  enviar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/pedidos/ver/?id=p1'));
  expect(enviados()).toEqual([
    { id: 'r1', dataEntrega: '2026-12-28', enderecoId: 'e1', observacao: 'Sem folha murcha', itens: [
      { produtoUnidadeId: 'cx', quantidade: 3, precoCentavos: 7500 }, { produtoUnidadeId: 'kg', quantidade: 2.5, precoCentavos: 450 },
    ] },
  ]);
  expect(salvo()).toBeNull();
  // Não pisca "vazio" enquanto o pedido abre.
  expect(screen.queryByText('Seu pedido está vazio.')).toBeNull();
});

test('revisar: só item sem preço, vários endereços e nenhum endereço', async () => {
  api['GET /api/opcoes-de-entrega'] = () => ok({ ...OPCOES, enderecos: [...OPCOES.enderecos, { id: 'e2', descricao: 'Rua 2', referencia: null }] });
  await revisar({ itens: [item('ru', 1, 'Rúcula', 'Molho')] });
  expect(texto()).toMatch(/Preço a confirmar$/);
  const endereco = screen.getByLabelText('Endereço');
  expect(within(endereco).getAllByRole('option').map((o) => o.textContent)).toEqual(['Escolha o endereço', 'Rua 1', 'Rua 2']);
  await waitFor(() => expect(screen.getByLabelText('Data da entrega')).toHaveValue('2026-12-28'));
  enviar();
  await waitFor(() => expect(endereco).toHaveFocus());
  expect(endereco).toHaveAccessibleDescription('Escolha o endereço.');
  expect(enviados()).toEqual([]);
  digitar(endereco, 'e2');
  await waitFor(() => expect(endereco).toHaveValue('e2'));
  enviar();
  await waitFor(() => expect(enviados()).toEqual([expect.objectContaining({ enderecoId: 'e2', itens: [{ produtoUnidadeId: 'ru', quantidade: 1 }] })]));

  cleanup();
  guardar();
  api['GET /api/opcoes-de-entrega'] = () => ok({ ...OPCOES, enderecos: [] });
  abrir(<RevisarPedido />, REVISAR);
  expect(await screen.findByText('Você ainda não tem endereço cadastrado. Peça para cadastrarem.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Enviar pedido' })).toBeNull();
});

test('revisar: data que passou do limite não troca sozinha; nota fechada mostra o erro na data', async () => {
  await revisar({ dataEntrega: '2026-12-27', enderecoId: 'sumiu' });
  const data = screen.getByLabelText('Data da entrega');
  expect(data).toHaveValue('');
  expect(data).toHaveAccessibleDescription('O horário para 27/12 acabou.');
  expect(screen.getByLabelText('Endereço')).toHaveAccessibleDescription('Este endereço não está mais disponível. Escolha outro.');
  enviar();
  await waitFor(() => expect(data).toHaveFocus());
  expect(enviados()).toEqual([]);
  digitar(data, '2026-12-29');
  digitar(screen.getByLabelText('Endereço'), 'e1');
  await waitFor(() => expect(data).toHaveValue('2026-12-29'));
  api['POST /api/pedidos'] = () => recusa(409, 'NOTA_FECHADA', 'A entrega de 29/12 já foi fechada.', 'dataEntrega');
  enviar();
  await waitFor(() => expect(data).toHaveAccessibleDescription(/^A entrega de 29\/12 já foi fechada\./));
  await waitFor(() => expect(data).toHaveFocus());
  digitar(data, '2026-12-28');
  await waitFor(() => expect(data).toHaveAccessibleDescription('Peça até domingo, 27/12, 18:00.'));

  // O horário acaba com a tela aberta: a API recusa, e as datas são buscadas de novo.
  api['POST /api/pedidos'] = () => recusa(409, 'HORARIO_LIMITE', 'x', 'dataEntrega');
  api['GET /api/opcoes-de-entrega'] = () => ok({ ...OPCOES, datas: OPCOES.datas.slice(1) });
  enviar();
  await waitFor(() => expect(data).toHaveAccessibleDescription('O horário para 28/12 acabou.'));
  expect(data).toHaveValue('');
  expect(salvo().valor.dataEntrega).toBe('2026-12-28');
});

test('revisar: preço que mudou e produto que saiu são marcados, e nada sai sozinho', async () => {
  await revisar({ itens: [item('cx', 2), item('ru', 1, 'Rúcula', 'Molho')] });
  await waitFor(() => expect(salvo().valor.enderecoId).toBe('e1'));
  api['POST /api/pedidos'] = () => recusa(409, 'PRECO_MUDOU', 'O preço mudou: Tomate. Confira o valor e envie de novo.', 'itens');
  api['GET /api/catalogo'] = () => ok({ produtos: catalogo(8000).slice(0, 1) });
  enviar();
  expect(await screen.findByRole('alert')).toHaveTextContent('O preço mudou: Tomate. Confira o valor e envie de novo.');
  await waitFor(() => expect(texto()).toContain('Preço novo: R$ 80,00'));
  expect(texto()).toContain('Não disponível. Tire do pedido.');
  expect(texto()).toContain('Total R$ 160,00');
  expect(salvo().valor.itens).toHaveLength(2);
  api['POST /api/pedidos'] = () => ok({ pedido: PEDIDO, repetido: false });
  fireEvent.click(botao('Tirar Rúcula, Molho'));
  await waitFor(() => expect(salvo().valor.itens).toHaveLength(1));
  enviar();
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(enviados().map((e) => [e.id, e.itens[0].precoCentavos])).toEqual([['r1', 7500], ['r1', 8000]]);
});

test('revisar: item quebrado em unidade que não aceita mais trava o envio', async () => {
  await revisar({ itens: [item('cx', 2.5)] });
  expect(campo('Tomate, Caixa')).toHaveAccessibleDescription('Use um número inteiro, como 2.');
  enviar();
  expect(campo('Tomate, Caixa')).toHaveFocus();
  expect(enviados()).toEqual([]);
  expect(campo('Tomate, Caixa')).toHaveValue('2,5');
});

test('resposta perdida: usa o mesmo id e, com mudança no meio, avisa até "Entendi"', async () => {
  await revisar();
  await waitFor(() => expect(salvo().valor.enderecoId).toBe('e1'));
  api['POST /api/pedidos'] = semRede;
  enviar();
  const alerta = await screen.findByRole('alert');
  expect(alerta).toHaveTextContent('Sem conexão com o sistema. Confira sua internet.Seu pedido continua salvo neste aparelho.');
  expect(salvo().valor).toMatchObject({ id: 'r1', tentado: true, mudou: false });
  fireEvent.click(botao('Aumentar Tomate, Caixa'));
  await waitFor(() => expect(salvo().valor).toMatchObject({ mudou: true, itens: [{ quantidade: 3 }] }));
  api['POST /api/pedidos'] = () => ok({ pedido: PEDIDO, repetido: true });
  enviar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/pedidos/ver/?id=p1'));
  expect(enviados().map((e) => e.id)).toEqual(['r1', 'r1']);
  expect(await screen.findByText('Este pedido já tinha sido enviado, sem as últimas mudanças. Confira como ficou.')).toBeInTheDocument();
  expect(screen.queryByText('Pedido enviado.')).toBeNull();
  fireEvent.click(botao('Entendi'));
  await waitFor(() => expect(screen.queryByText(/já tinha sido enviado/)).toBeNull());
});

test('recusa de regra vem depois da busca pelo id: nada foi gravado, e a mudança seguinte não dá aviso', async () => {
  await revisar();
  await waitFor(() => expect(salvo().valor.enderecoId).toBe('e1'));
  // Recusado, corrigido, gravado sem a resposta chegar, e enviado de novo.
  api['POST /api/pedidos'] = () => recusa(409, 'NOTA_FECHADA', 'x', 'dataEntrega');
  enviar();
  await waitFor(() => expect(salvo().valor).toMatchObject({ id: 'r1', tentado: false, mudou: false }));
  digitar(screen.getByLabelText('Data da entrega'), '2026-12-29');
  await waitFor(() => expect(screen.getByLabelText('Data da entrega')).toHaveValue('2026-12-29'));
  api['POST /api/pedidos'] = semRede;
  enviar();
  await screen.findByRole('alert');
  expect(salvo().valor).toMatchObject({ tentado: true, mudou: false });
  api['POST /api/pedidos'] = () => ok({ pedido: PEDIDO, repetido: true });
  enviar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/pedidos/ver/?id=p1'));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.queryByText(/já tinha sido enviado/)).toBeNull();
  expect(enviados().map((e) => e.id)).toEqual(['r1', 'r1', 'r1']);
});

test.each([
  ['sem resposta', () => semRede()], ['erro do servidor', () => recusa(500, 'ERRO_INTERNO', 'x')], ['fora do ar', () => recusa(503, 'BANCO_FORA', 'x')],
  ['corpo recusado antes da busca pelo id', () => recusa(400, 'CAMPO_INVALIDO', 'x', 'itens')], ['sem sessão', () => recusa(401, 'SEM_SESSAO', 'x')],
  ['sem permissão', () => recusa(403, 'SEM_PERMISSAO', 'x')],
])('%s: pode ter gravado antes, e a marca de tentado e mudou continua', async (_caso, responder) => {
  await revisar({ dataEntrega: '2026-12-28', enderecoId: 'e1', tentado: true, mudou: true });
  api['POST /api/pedidos'] = responder;
  enviar();
  await screen.findByRole('alert');
  expect(salvo().valor).toMatchObject({ id: 'r1', tentado: true, mudou: true });
});

test('observação mudada em outra aba aparece aqui e é a que vai; quem está digitando não é atrapalhado', async () => {
  await revisar();
  await waitFor(() => expect(salvo().valor.enderecoId).toBe('e1'));
  const observacao = screen.getByLabelText('Observação (opcional)');
  const outraAba = async (texto: string) => {
    const guardado = salvo();
    localStorage.setItem('rascunho', JSON.stringify({ ...guardado, valor: { ...guardado.valor, observacao: texto } }));
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'rascunho' }));
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  };
  await outraAba('da outra');
  expect(observacao).toHaveValue('da outra');
  fireEvent.focus(observacao);
  digitar(observacao, 'da outra e minha');
  expect(observacao).toHaveValue('da outra e minha');
  await outraAba('mais nova');
  expect(observacao).toHaveValue('da outra e minha');
  // Com o campo ainda aberto, vai o que está na tela.
  enviar();
  await waitFor(() => expect(enviados()).toHaveLength(1));
  expect(enviados()[0].observacao).toBe('da outra e minha');
});

test('observação: ao sair do campo, mostra a que está guardada', async () => {
  await revisar({ observacao: 'antiga' });
  const observacao = screen.getByLabelText('Observação (opcional)');
  digitar(observacao, 'minha');
  await waitFor(() => expect(salvo().valor.observacao).toBe('minha'));
  fireEvent.blur(observacao);
  expect(observacao).toHaveValue('minha');
});

test('id de outro pedido: a próxima tentativa vai com um novo', async () => {
  await revisar();
  await waitFor(() => expect(salvo().valor.enderecoId).toBe('e1'));
  api['POST /api/pedidos'] = () => recusa(409, 'ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  enviar();
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível enviar. Tente de novo.');
  enviar();
  await waitFor(() => expect(enviados()).toHaveLength(2));
  const [um, dois] = enviados();
  expect(um.id).toBe('r1');
  expect(dois.id).toMatch(/^[0-9a-f-]{36}$/);
});

test('revisar sem internet: abre com o catálogo salvo e pede internet para a entrega', async () => {
  guardar();
  localStorage.setItem('catalogo', JSON.stringify({ usuarioId: 'a', em: Date.now(), valor: catalogo() }));
  localStorage.setItem('quem-entrou', JSON.stringify({ usuario: ANA, em: Date.now() }));
  for (const rota of ['GET /api/sessao', 'GET /api/catalogo', 'GET /api/opcoes-de-entrega']) api[rota] = semRede;
  abrir(<RevisarPedido />, REVISAR);
  expect(await screen.findByText('Para escolher data e endereço, conecte à internet.')).toBeInTheDocument();
  expect(texto()).toContain('Total R$ 150,00');
  expect(screen.queryByRole('button', { name: 'Enviar pedido' })).toBeNull();
});

test('"Atualizando" só aparece depois de 1 segundo, com a data do que está salvo, e some com a resposta ou a falha', async () => {
  const em = Date.parse('2026-12-27T18:00:00Z');
  vi.spyOn(Date, 'now').mockReturnValue(em + 60_000);
  localStorage.setItem('catalogo', JSON.stringify({ usuarioId: 'a', em, valor: catalogo() }));
  let responder: (r: Response) => void = () => {};
  let falhar: () => void = () => {};
  api['GET /api/catalogo'] = () => new Promise((resolve, reject) => {
    responder = resolve;
    falhar = () => reject(new TypeError('x'));
  });
  for (const [conteudo, endereco] of [[<Catalogo key="c" />, '/cliente/catalogo/'], [<RevisarPedido key="r" />, REVISAR]] as const) {
    guardar();
    abrir(conteudo, endereco);
    await screen.findByLabelText('Quantidade de Tomate, Caixa');
    expect(screen.queryByText(/^Atualizando/)).toBeNull();
    const aviso = await screen.findByText('Atualizando. Preços de 27/12, 15:00.', undefined, { timeout: 2000 });
    expect(aviso.parentElement).toHaveAttribute('role', 'status');
    if (endereco === REVISAR) {
      await act(async () => falhar());
      expect(await screen.findByText(/^Não foi possível atualizar\. Este catálogo é de 27\/12, 15:00\./)).toBeInTheDocument();
    } else await act(async () => responder(ok({ produtos: catalogo() })));
    await waitFor(() => expect(screen.queryByText(/^Atualizando/)).toBeNull());
    cleanup();
    localStorage.setItem('catalogo', JSON.stringify({ usuarioId: 'a', em, valor: catalogo() }));
  }
  vi.restoreAllMocks();
});

test('sair: avisa que o rascunho some; se falhar, ele fica marcado até a sessão decidir', async () => {
  abrir(<Conta />, '/conta/');
  await screen.findByRole('button', { name: 'Sair' });
  expect(screen.queryByText(/pedido que você está montando/)).toBeNull();
  for (const [depois, fica] of [[ANA, true], [null, false]] as const) {
    cleanup();
    guardar();
    api['GET /api/sessao'] = () => ok({ usuario: ANA });
    api['DELETE /api/sessao'] = semRede;
    abrir(<Conta />, '/conta/');
    expect(await screen.findByText('Ao sair, o pedido que você está montando será apagado.')).toBeInTheDocument();
    fireEvent.click(botao('Sair'));
    expect(await screen.findByText(/Não foi possível sair/)).toBeInTheDocument();
    expect(salvo()).toMatchObject({ saindo: true, valor: BASE });
    // Fecha o app e abre de novo.
    cleanup();
    api['GET /api/sessao'] = () => ok({ usuario: depois });
    abrir(<p>x</p>, '/cliente/notas/');
    await waitFor(() => expect(salvo()?.saindo).toBeUndefined());
    expect(salvo()?.valor).toEqual(fica ? BASE : undefined);
  }
  cleanup();
  guardar();
  api['GET /api/sessao'] = () => ok({ usuario: ANA });
  // Como no servidor: depois da saída, a consulta que a tela ainda faz já não acha sessão.
  let consultas = 0;
  api['DELETE /api/sessao'] = () => {
    api['GET /api/sessao'] = () => {
      consultas += 1;
      return ok({ usuario: null });
    };
    return ok({ usuario: null });
  };
  abrir(<Conta />, '/conta/');
  fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
  await waitFor(() => expect(abrirDoZero).toHaveBeenCalledWith('/entrar/'));
  expect(localStorage.length).toBe(0);
  await waitFor(() => expect(consultas).toBeGreaterThan(0));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(localStorage.length).toBe(0);
});

test('pedidos: vazia, cartões com situação e total, e o aviso dos 50', async () => {
  abrir(<ListaDePedidos />, '/cliente/pedidos/');
  expect(await screen.findByText('Você ainda não fez nenhum pedido.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ver catálogo' })).toBeInTheDocument();
  cleanup();
  const situacoes = ['aberta', 'confirmada', 'em_rota', 'entregue', 'cancelado'] as const;
  const pedidos = Array.from({ length: 50 }, (_, i) => ({ ...PEDIDO, id: `p${i}`, situacao: situacoes[i % 5], ...(i === 1 && { quantosItens: 1, itensSemPreco: 0 }), ...(i === 2 && { itensSemPreco: 2 }) }));
  api['GET /api/pedidos'] = () => ok({ pedidos });
  abrir(<ListaDePedidos />, '/cliente/pedidos/');
  await screen.findByText('Aparecem os 50 pedidos mais novos.');
  expect(within(screen.getByRole('main')).getAllByRole('link').slice(0, 5).map((a) => a.textContent!.replaceAll('\u00a0', ' '))).toEqual([
    'Entrega segunda, 28/12Rua 12 itensTotal até agora R$ 11,251 item com preço a confirmarEnviado',
    'Entrega segunda, 28/12Rua 11 itemTotal R$ 11,25Confirmado',
    'Entrega segunda, 28/12Rua 12 itensPreço a confirmarSaiu para entrega',
    'Entrega segunda, 28/12Rua 12 itensTotal até agora R$ 11,251 item com preço a confirmarEntregue',
    'Entrega segunda, 28/12Rua 12 itensTotal até agora R$ 11,251 item com preço a confirmarCancelado',
  ]);
});

test('pedido feito pela equipe: a lista e o pedido dizem, sem nome, e os textos não falam que o cliente pediu ou escreveu', async () => {
  const [rucula, tomate] = PEDIDO.itens;
  const mudado = { ...tomate, nomeDigitado: 'tomatinho', quantidade: 1, mudancas: [{ qtdAntes: 2.5, qtdDepois: 1, precoAntesCentavos: 450, precoDepoisCentavos: 450, motivo: 'Faltou', em: PEDIDO.criadoEm }] };
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, pelaEquipe: true, itens: [rucula, mudado] } });
  api['GET /api/pedidos'] = () => ok({ pedidos: [{ ...PEDIDO, pelaEquipe: true }, { ...PEDIDO, id: 'p2' }] });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Nota 0152');
  expect(texto()).toContain('Rua 1Feito por nossa equipe em 27/12, 15:00Itens');
  expect(texto()).toContain('TomateEscrito no pedido: tomatinhoKg: 1 × R$ 4,50');
  expect(texto()).toContain('Pedido: 2,5. Ficou 1.');
  expect(texto()).not.toMatch(/Você (pediu|escreveu)|Enviado em/);
  cleanup();
  abrir(<ListaDePedidos />, '/cliente/pedidos/');
  await screen.findAllByRole('link', { name: /Entrega segunda/ });
  expect(within(screen.getByRole('main')).getAllByRole('link').map((a) => a.textContent!.includes('Feito por nossa equipe'))).toEqual([true, false]);
});

test('pedido: tudo que ele mostra, e o que não existe', async () => {
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Nota 0152');
  expect(texto()).toBe(
    'EnviadoNota 0152Entrega segunda, 28/12Rua 1Enviado em 27/12, 15:00ItensRúculaMolho: 3Preço a confirmarTomateKg: 2,5 × R$ 4,50R$ 11,25' +
      'Observação: Sem folha murchaTotal até agora R$ 11,251 item com preço a confirmarControle interno, sem valor fiscal' +
      'Vai junto na mesma entrega:Pedido de 27/12, 14:00'
  );
  expect(screen.getByRole('link', { name: 'Pedido de 27/12, 14:00' })).toHaveAttribute('href', expect.stringContaining('id=p0'));
  cleanup();
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, situacao: 'confirmada', dataEntrega: '2026-12-31', dataMudou: { de: '2026-12-28', para: '2026-12-31' } } });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Nota 0152');
  expect(texto()).toMatch(/^ConfirmadoNota 0152Entrega quinta, 31\/12A entrega mudou de 28\/12 para 31\/12\.Rua 1/);
  api['GET /api/pedidos/x'] = () => recusa(404, 'PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.');
  for (const endereco of ['/cliente/pedidos/ver/?id=x', '/cliente/pedidos/ver/']) {
    cleanup();
    abrir(<VerPedido />, endereco);
    expect(await screen.findByText('Pedido não encontrado.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver pedidos' })).toBeInTheDocument();
  }
});

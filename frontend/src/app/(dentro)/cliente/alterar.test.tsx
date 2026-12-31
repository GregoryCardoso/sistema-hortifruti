// @vitest-environment jsdom
// Início, repetir, alterar e cancelar, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { ItemDoPedido, Mudanca, Pedido, PedidoDaLista, ProdutoDoCatalogo, ProximaEntrega } from '@/types/api';
import RevisarPedido from './catalogo/revisar/RevisarPedido';
import Inicio from './inicio/Inicio';
import AlterarPedido from './pedidos/alterar/AlterarPedido';
import VerPedido from './pedidos/ver/VerPedido';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const ANA = { id: 'a', nome: 'Ana', papel: 'cliente' };
const CATALOGO: ProdutoDoCatalogo[] = [
  { id: 't', nome: 'Tomate', categoria: null, fotoUrl: null, disponivel: true, unidades: [
    { produtoUnidadeId: 'cx', nome: 'Caixa', conteudo: '20 kg', aceitaFracao: false, precoCentavos: 8000 },
    { produtoUnidadeId: 'kg', nome: 'Kg', conteudo: null, aceitaFracao: true, precoCentavos: 500 },
  ] },
  { id: 'r', nome: 'Rúcula', categoria: null, fotoUrl: null, disponivel: false, unidades: [{ produtoUnidadeId: 'ru', nome: 'Molho', conteudo: null, aceitaFracao: false, precoCentavos: null }] },
];
const OPCOES = {
  datas: [{ data: '2026-12-28', pedirAte: '2026-12-27T21:00:00.000Z' }],
  enderecos: [{ id: 'e1', descricao: 'Rua 1', referencia: null }, { id: 'e2', descricao: 'Rua 2', referencia: null }],
};
// O que todo item do catálogo traz a mais: nada escrito à mão.
const DO_CATALOGO = { situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false } as const;
const PEDIDO: Pedido = {
  id: 'p1', criadoEm: '2026-12-26T18:00:00.000Z', dataEntrega: '2026-12-28', endereco: 'Rua 2', notaNumero: 152, situacao: 'aberta', pelaEquipe: false, quantosItens: 2, totalCentavos: 1125,
  itensSemPreco: 1, observacao: 'Sem folha murcha', versao: 4, outrosPedidos: [], podeAlterar: true, alterarAte: '2026-12-27T21:00:00.000Z', dataMudou: null, motivoCancelamento: null, notaId: null, entregueEm: null, fotos: [],
  itens: [
    { id: 'i1', produtoUnidadeId: 'ru', nome: 'Rúcula', unidade: 'Molho', conteudo: null, aceitaFracao: false, quantidadePedida: 3, quantidade: 3, precoCentavos: null, subtotalCentavos: null, mudancas: [], ...DO_CATALOGO },
    { id: 'i2', produtoUnidadeId: 'kg', nome: 'Tomate', unidade: 'Kg', conteudo: null, aceitaFracao: true, quantidadePedida: 2.5, quantidade: 2.5, precoCentavos: 450, subtotalCentavos: 1125, mudancas: [], ...DO_CATALOGO },
  ],
};
const ENTREGA: ProximaEntrega = { data: '2026-12-28', endereco: 'Rua 1', situacao: 'aberta', pedidos: 2, totalCentavos: 16125, itensSemPreco: 1 };

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  // O jsdom não tem o `<dialog>` completo.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  api = {
    'GET /api/sessao': () => ok({ usuario: ANA }), 'GET /api/inicio': () => ok({ proximasEntregas: [ENTREGA], emAbertoCentavos: 0, creditoCentavos: 0 }), 'GET /api/catalogo': () => ok({ produtos: CATALOGO }),
    'GET /api/opcoes-de-entrega': () => ok(OPCOES), 'GET /api/pedidos': () => ok({ pedidos: [PEDIDO] }), 'GET /api/pedidos/p1': () => ok({ pedido: PEDIDO }),
    'PUT /api/pedidos/p1': () => ok({ pedido: PEDIDO }), 'POST /api/pedidos/p1/cancelar': () => ok({ pedido: { ...PEDIDO, situacao: 'cancelado' } }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const abrirInicio = () => abrir(<Inicio />, '/cliente/inicio/');
const abrirAlterar = () => abrir(<AlterarPedido />, '/cliente/pedidos/alterar/?pedido=p1');
const botao = (name: string) => screen.getByRole('button', { name });
const repetir = () => screen.findByRole('button', { name: 'Repetir último pedido' });
const campo = (nome: string) => screen.getByLabelText(`Quantidade de ${nome}`);
const digitar = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const salvo = () => JSON.parse(localStorage.getItem('rascunho') ?? 'null');
const RASCUNHO = { id: 'r1', dataEntrega: null, enderecoId: null, observacao: '', itens: [{ produtoUnidadeId: 'cx', quantidade: 2, nome: 'Tomate', unidade: 'Caixa' }], digitados: [], tentado: false, mudou: false };
const guardar = (dados: object = {}) => localStorage.setItem('rascunho', JSON.stringify({ usuarioId: 'a', em: Date.now(), valor: { ...RASCUNHO, ...dados } }));
const enviados = (metodo: string) =>
  vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === metodo).map(([url, opcoes]) => [url, opcoes!.body && JSON.parse(opcoes!.body as string)]);

test('início: próxima entrega, dois endereços em dois cartões, nenhuma, e só os botões que servem', async () => {
  api['GET /api/inicio'] = () => ok({ proximasEntregas: [ENTREGA, { ...ENTREGA, endereco: 'Rua 2', situacao: 'em_rota', pedidos: 1, totalCentavos: 0, itensSemPreco: 2 }], emAbertoCentavos: 0, creditoCentavos: 0 });
  abrirInicio();
  await screen.findByText('Rua 2');
  await repetir();
  expect(within(screen.getByRole('region', { name: 'Próxima entrega' })).getAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '))).toEqual([
    'segunda, 28/12Rua 12 pedidosTotal até agora R$ 161,251 item com preço a confirmarEnviado', 'segunda, 28/12Rua 21 pedidoPreço a confirmarSaiu para entrega',
  ]);
  expect(screen.getByRole('link', { name: 'Novo pedido' })).toHaveAttribute('href', expect.stringContaining('/cliente/catalogo'));
  cleanup();

  guardar();
  api['GET /api/inicio'] = () => ok({ proximasEntregas: [], emAbertoCentavos: 0, creditoCentavos: 0 });
  api['GET /api/pedidos'] = () => ok({ pedidos: [{ ...PEDIDO, situacao: 'cancelado' }] satisfies PedidoDaLista[] });
  abrirInicio();
  expect(await screen.findByText('Nenhuma entrega marcada.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Continuar pedido' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Repetir último pedido' })).toBeNull();
});

test('início sem internet: avisa, e ainda dá para montar um pedido', async () => {
  localStorage.setItem('quem-entrou', JSON.stringify({ usuario: ANA, em: Date.now() }));
  for (const rota of Object.keys(api)) api[rota] = semRede;
  abrirInicio();
  expect(await screen.findByRole('link', { name: 'Novo pedido' })).toBeInTheDocument();
  expect(await within(screen.getByRole('main')).findByRole('alert')).toHaveTextContent('Sem conexão com o sistema. Confira sua internet.');
});

test('repetir: último não cancelado, só o disponível, mesma quantidade e endereço, preço de hoje; avisa e não envia', async () => {
  api['GET /api/pedidos'] = () => ok({ pedidos: [{ ...PEDIDO, id: 'p2', situacao: 'cancelado' }, PEDIDO] });
  const { rerender } = abrirInicio();
  fireEvent.click(await repetir());
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/cliente/catalogo/revisar/'));
  expect(salvo().valor).toEqual({
    id: expect.any(String), dataEntrega: null, enderecoId: 'e2', observacao: '', tentado: false, mudou: false, digitados: [], itens: [{ produtoUnidadeId: 'kg', quantidade: 2.5, nome: 'Tomate', unidade: 'Kg' }],
  });
  window.history.replaceState(null, '', '/cliente/catalogo/revisar/');
  rerender(<Area><RevisarPedido /></Area>);
  expect(await screen.findByText('Ficaram de fora: Rúcula.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByLabelText('Endereço')).toHaveValue('e2'));
  expect(texto()).toContain('Total R$ 12,50');
  expect(enviados('POST')).toEqual([]);
});

test('repetir com rascunho pergunta antes; a quantidade errada de antes não volta', async () => {
  guardar({ itens: [{ produtoUnidadeId: 'kg', quantidade: 1, nome: 'Tomate', unidade: 'Kg' }] });
  const { rerender } = abrir(<RevisarPedido />, '/cliente/catalogo/revisar/');
  digitar(await screen.findByLabelText('Quantidade de Tomate, Kg'), '1,2345');
  window.history.replaceState(null, '', '/cliente/inicio/');
  rerender(<Area><Inicio /></Area>);
  const antes = salvo();
  fireEvent.click(await repetir());
  const pergunta = await screen.findByRole('dialog', { name: 'Trocar o pedido que você está montando?' });
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
  expect([salvo(), router.push.mock.calls]).toEqual([antes, []]);
  fireEvent.click(await repetir());
  fireEvent.click(botao('Trocar'));
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  expect(salvo().valor.itens[0].quantidade).toBe(2.5);
  expect(salvo().valor.id).not.toBe('r1');
  window.history.replaceState(null, '', '/cliente/catalogo/revisar/');
  rerender(<Area><RevisarPedido /></Area>);
  await waitFor(() => expect(campo('Tomate, Kg')).toHaveValue('2,5'));
});

test('repetir: outra aba montou um pedido durante a busca; ele fica, e o botão passa a perguntar', async () => {
  let responder: (r: Response) => void = () => {};
  api['GET /api/pedidos/p1'] = () => new Promise((resolve) => (responder = resolve));
  abrirInicio();
  fireEvent.click(await repetir());
  guardar({ id: 'da-outra' });
  await act(async () => responder(ok({ pedido: PEDIDO })));
  expect(await screen.findByText('Há um pedido sendo montado. Toque de novo para decidir se quer trocar.')).toBeVisible();
  expect([salvo().valor.id, router.push.mock.calls]).toEqual(['da-outra', []]);
  api['GET /api/pedidos/p1'] = () => ok({ pedido: PEDIDO });
  fireEvent.click(await repetir());
  fireEvent.click(botao('Trocar'));
  await waitFor(() => expect(router.push).toHaveBeenCalled());
});

test('repetir: nada disponível, falha e quem saiu da tela não mexem no rascunho', async () => {
  api['GET /api/catalogo'] = () => ok({ produtos: CATALOGO.slice(1) });
  abrirInicio();
  fireEvent.click(await repetir());
  expect(await screen.findByText('Nenhum produto do último pedido está disponível agora.')).toBeInTheDocument();
  api['GET /api/catalogo'] = semRede;
  fireEvent.click(await repetir());
  expect(await screen.findByText('Sem conexão com o sistema. Confira sua internet.')).toBeInTheDocument();
  cleanup();
  let responder: (r: Response) => void = () => {};
  api['GET /api/catalogo'] = () => new Promise((resolve) => (responder = resolve));
  const { rerender } = abrirInicio();
  fireEvent.click(await repetir());
  await waitFor(() => expect(enviados('GET').at(-1)?.[0]).toBe('/api/opcoes-de-entrega'));
  rerender(<Area><p>outra tela</p></Area>);
  await act(async () => {
    responder(ok({ produtos: CATALOGO }));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect([salvo(), router.push.mock.calls]).toEqual([null, []]);
});

test('pedido: alterar e cancelar só com `podeAlterar`; cancelar pergunta, mostra a recusa e volta para a lista', async () => {
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  expect(await screen.findByText('Você pode mudar até domingo, 27/12, 18:00.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Alterar pedido' })).toHaveAttribute('href', expect.stringContaining('/cliente/pedidos/alterar'));
  api['POST /api/pedidos/p1/cancelar'] = () => recusa(409, 'PEDIDO_FECHADO', 'Este pedido não pode mais ser mudado.');
  fireEvent.click(botao('Cancelar pedido'));
  const pergunta = screen.getByRole('dialog', { name: 'Cancelar este pedido?' });
  expect(pergunta).toHaveAccessibleDescription('Os outros pedidos desta entrega continuam.');
  expect(enviados('POST')).toEqual([]);
  fireEvent.click(botao('Sim, cancelar'));
  expect(await within(pergunta).findByRole('alert')).toHaveTextContent('Este pedido não pode mais ser mudado.');
  api['POST /api/pedidos/p1/cancelar'] = () => ok({ pedido: { ...PEDIDO, situacao: 'cancelado' } });
  fireEvent.click(botao('Sim, cancelar'));
  fireEvent.click(botao('Sim, cancelar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/pedidos/'));
  expect(enviados('POST')).toHaveLength(2);

  cleanup();
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, podeAlterar: false } });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Nota 0152');
  expect(screen.queryByText(/Você pode mudar até/)).toBeNull();
  expect(screen.queryByRole('link', { name: 'Alterar pedido' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).toBeNull();
});

test('pedido: o prazo acabou com a tela aberta; ao fechar a pergunta, mudar deixa de ser oferecido', async () => {
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByRole('button', { name: 'Cancelar pedido' });
  api['POST /api/pedidos/p1/cancelar'] = () => recusa(409, 'PEDIDO_FECHADO', 'Este pedido não pode mais ser mudado.');
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, podeAlterar: false } });
  fireEvent.click(botao('Cancelar pedido'));
  fireEvent.click(botao('Sim, cancelar'));
  const pergunta = screen.getByRole('dialog');
  expect(await within(pergunta).findByRole('alert')).toHaveTextContent('Este pedido não pode mais ser mudado.');
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Alterar pedido' })).toBeNull());
  expect(screen.queryByText(/Você pode mudar até/)).toBeNull();
  expect(screen.getByText('Nota 0152')).toBeInTheDocument();
});

test('alterar: muda, tira e grava com a versão que estava na tela; quantidade errada não vai', async () => {
  abrirAlterar();
  const kg = await screen.findByLabelText('Quantidade de Tomate, Kg');
  expect(screen.getByLabelText('Observação (opcional)')).toHaveValue('Sem folha murcha');
  digitar(campo('Rúcula, Molho'), '2,5');
  fireEvent.click(botao('Salvar'));
  expect(campo('Rúcula, Molho')).toHaveFocus();
  expect(enviados('PUT')).toEqual([]);
  fireEvent.click(botao('Tirar Rúcula, Molho'));
  expect(screen.getByRole('heading', { name: 'Itens' })).toHaveFocus();
  fireEvent.click(botao('Aumentar Tomate, Kg'));
  expect(kg).toHaveValue('3,5');
  expect(texto()).toContain('Total R$ 15,75');
  digitar(screen.getByLabelText('Observação (opcional)'), '');
  fireEvent.click(botao('Salvar'));
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/pedidos/ver/?id=p1'));
  expect(enviados('PUT')).toEqual([['/api/pedidos/p1', { versao: 4, observacao: '', itens: [{ id: 'i2', quantidade: 3.5 }] }]]);
});

test('alterar: recusas ficam na tela com o que foi mudado, e "Ver como ficou" recomeça', async () => {
  abrirAlterar();
  digitar(await screen.findByLabelText('Quantidade de Tomate, Kg'), '9');
  api['PUT /api/pedidos/p1'] = () => recusa(400, 'TEXTO_LONGO', 'Use no máximo 200 caracteres.', 'observacao');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(screen.getByLabelText('Observação (opcional)')).toHaveFocus());
  expect(screen.getByLabelText('Observação (opcional)')).toHaveAccessibleDescription('Use no máximo 200 caracteres.');
  api['PUT /api/pedidos/p1'] = () => recusa(409, 'PEDIDO_MUDOU', 'Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.');
  fireEvent.click(botao('Salvar'));
  expect(await screen.findByText(/^Este pedido mudou depois que você abriu/)).toBeInTheDocument();
  expect(campo('Tomate, Kg')).toHaveValue('9');
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, versao: 5, observacao: null, itens: [{ ...PEDIDO.itens[1], quantidade: 7 }] } });
  fireEvent.click(botao('Ver como ficou'));
  await waitFor(() => expect(campo('Tomate, Kg')).toHaveValue('7'));
  expect(screen.queryByLabelText('Quantidade de Rúcula, Molho')).toBeNull();
  api['PUT /api/pedidos/p1'] = () => recusa(400, 'PEDIDO_VAZIO', 'Para tirar tudo, cancele o pedido.', 'itens');
  fireEvent.click(botao('Tirar Tomate, Kg'));
  expect(screen.getByText('Nenhum item.')).toBeInTheDocument();
  fireEvent.click(botao('Salvar'));
  expect(await screen.findByText('Para tirar tudo, cancele o pedido.')).toBeInTheDocument();
  expect(enviados('PUT').at(-1)).toEqual(['/api/pedidos/p1', { versao: 5, observacao: '', itens: [] }]);
});

test('alterar: quantidade quebrada já gravada fora de Kg não trava; fechado ou inexistente mostra a saída', async () => {
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, itens: [{ ...PEDIDO.itens[0], quantidade: 2.5 }] } });
  abrirAlterar();
  await screen.findByLabelText('Quantidade de Rúcula, Molho');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  cleanup();
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, podeAlterar: false } });
  abrirAlterar();
  expect(await screen.findByText('Este pedido não pode mais ser mudado.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ver pedido' })).toHaveAttribute('href', expect.stringContaining('id=p1'));
  api['GET /api/pedidos/p1'] = () => recusa(404, 'PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.');
  for (const endereco of ['?pedido=p1', '']) {
    cleanup();
    abrir(<AlterarPedido />, `/cliente/pedidos/alterar/${endereco}`);
    expect(await screen.findByText('Pedido não encontrado.')).toBeInTheDocument();
  }
});

const mudanca = (dados: Partial<Mudanca>): Mudanca => ({ qtdAntes: 10, qtdDepois: 5, precoAntesCentavos: 450, precoDepoisCentavos: 450, motivo: 'Faltou na lavoura', em: '2026-12-26T19:00:00.000Z', ...dados });
const [RUCULA, TOMATE] = PEDIDO.itens;
const AJUSTADO: ItemDoPedido = { ...TOMATE, quantidadePedida: 10, quantidade: 5, subtotalCentavos: 2250, editado: true, mudancas: [mudanca({})] };
const REMOVIDO: ItemDoPedido = { ...RUCULA, quantidade: 0, editado: true, mudancas: [mudanca({ qtdAntes: 3, qtdDepois: 0, precoAntesCentavos: null, precoDepoisCentavos: null, motivo: 'Acabou!' })] };

test('pedido ajustado: o que pediu, o que ficou e por quê (RN09)', async () => {
  const linhas = async (...itens: ItemDoPedido[]) => {
    cleanup();
    api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, itens } });
    abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
    return within(await screen.findByRole('region', { name: 'Itens' })).getAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '));
  };
  expect(await linhas(REMOVIDO, AJUSTADO)).toEqual([
    'RúculaMolhoRemovidoVocê pediu 3.De 3 para 0. Motivo: Acabou!', 'TomateKg: 5 × R$ 4,50R$ 22,50Você pediu 10. Ficou 5.De 10 para 5. Motivo: Faltou na lavoura.',
  ]);
  // Só o preço, os dois juntos, preço em item que não tinha e a volta ao que foi pedido.
  const mudancas = [mudanca({ qtdDepois: 10, precoDepoisCentavos: 400, motivo: 'a' }), mudanca({ precoAntesCentavos: 400, motivo: 'b' }), mudanca({ qtdAntes: 5, qtdDepois: 10, motivo: 'c' }), mudanca({ qtdDepois: 10, precoAntesCentavos: null, motivo: 'd' })];
  expect(await linhas({ ...AJUSTADO, quantidade: 10, subtotalCentavos: 4500, mudancas })).toEqual([
    'TomateKg: 10 × R$ 4,50R$ 45,00Preço de R$ 4,50 para R$ 4,00. Motivo: a.De 10 para 5. Preço de R$ 4,00 para R$ 4,50. Motivo: b.De 5 para 10. Motivo: c.Preço de R$ 4,50. Motivo: d.',
  ]);
  // Só removido: não há o que alterar, mas dá para cancelar.
  await linhas(REMOVIDO);
  expect(screen.queryByRole('link', { name: 'Alterar pedido' })).toBeNull();
  expect(botao('Cancelar pedido')).toBeInTheDocument();
});

test('pedido cancelado com a nota mostra o motivo; o que a própria pessoa cancelou, não', async () => {
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, situacao: 'cancelado', podeAlterar: false, motivoCancelamento: 'Faltou mercadoria' } });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Motivo: Faltou mercadoria.');
  expect(texto()).toMatch(/^CanceladoMotivo: Faltou mercadoria\.Nota 0152/);
  cleanup();
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, situacao: 'cancelado', podeAlterar: false } });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Nota 0152');
  expect(texto()).not.toContain('Motivo');
});

test('alterar: o ajustado vem marcado, o removido não aparece nem vai, e a recusa do aumento fica na tela', async () => {
  const outro = { ...RUCULA, id: 'i3', produtoUnidadeId: 'al', nome: 'Alface' };
  api['GET /api/pedidos/p1'] = () => ok({ pedido: { ...PEDIDO, itens: [outro, REMOVIDO, AJUSTADO] } });
  const recusou = 'Já ajustado por nós: Tomate. Dá para diminuir, mas não aumentar. Se precisar de mais, faça outro pedido.';
  api['PUT /api/pedidos/p1'] = () => recusa(409, 'ITEM_AJUSTADO', recusou, 'itens');
  abrirAlterar();
  await screen.findByLabelText('Quantidade de Tomate, Kg');
  expect(within(screen.getByRole('main')).getAllByRole('listitem').map((li) => li.textContent!.includes('Já ajustado por nós. Dá para diminuir ou tirar.'))).toEqual([false, true]);
  fireEvent.click(botao('Aumentar Tomate, Kg'));
  fireEvent.click(botao('Salvar'));
  expect(await screen.findByText(recusou)).toBeInTheDocument();
  expect(campo('Tomate, Kg')).toHaveValue('6');
  expect(enviados('PUT')).toEqual([['/api/pedidos/p1', { versao: 4, observacao: 'Sem folha murcha', itens: [{ id: 'i3', quantidade: 3 }, { id: 'i2', quantidade: 6 }] }]]);
});

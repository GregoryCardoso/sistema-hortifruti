// @vitest-environment jsdom
// Item escrito à mão, do catálogo ao pedido, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { DadosDoPedido, ItemDoPedido, Pedido, ProdutoDoCatalogo } from '@/types/api';
import Catalogo from './catalogo/Catalogo';
import EscreverItem from './catalogo/escrever/EscreverItem';
import RevisarPedido from './catalogo/revisar/RevisarPedido';
import AlterarPedido from './pedidos/alterar/AlterarPedido';
import VerPedido from './pedidos/ver/VerPedido';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const ANA = { id: 'a', nome: 'Ana', papel: 'cliente' };
const PRODUTOS: ProdutoDoCatalogo[] = [
  { id: 't', nome: 'Tomate', categoria: null, fotoUrl: null, disponivel: true, unidades: [{ produtoUnidadeId: 'cx', nome: 'Caixa', conteudo: null, aceitaFracao: false, precoCentavos: 7500 }] },
];
const UNIDADES = [{ id: 'u1', nome: 'Caixa', aceitaFracao: false }, { id: 'u2', nome: 'Kg', aceitaFracao: true }];
const OPCOES = { datas: [{ data: '2026-12-28', pedirAte: '2026-12-27T21:00:00.000Z' }], enderecos: [{ id: 'e1', descricao: 'Rua 1', referencia: null }] };
const itemDe = (dados: Partial<ItemDoPedido>): ItemDoPedido => ({
  id: 'i1', produtoUnidadeId: null, nome: 'gilo', unidade: 'Caixa', conteudo: null, aceitaFracao: false, quantidadePedida: dados.quantidade ?? 2, quantidade: 2, precoCentavos: null, subtotalCentavos: null,
  situacao: 'aguardando', nomeDigitado: 'gilo', observacao: null, motivoDaRecusa: null, editado: false, mudancas: [], ...dados,
});
// Como no servidor: os totais saem dos itens, e o recusado não conta.
const pedidoCom = (itens: ItemDoPedido[], dados: Partial<Pedido> = {}): Pedido => {
  const valem = itens.filter((i) => i.situacao !== 'recusado');
  return {
    id: 'p1', criadoEm: '2026-12-27T18:00:00.000Z', dataEntrega: '2026-12-28', endereco: 'Rua 1', notaNumero: 7, situacao: 'aberta', pelaEquipe: false, quantosItens: valem.length,
    totalCentavos: valem.reduce((soma, i) => soma + (i.subtotalCentavos ?? 0), 0), itensSemPreco: valem.filter((i) => i.precoCentavos === null).length,
    observacao: null, versao: 1, outrosPedidos: [], podeAlterar: true, alterarAte: '2026-12-27T21:00:00.000Z', dataMudou: null, motivoCancelamento: null, notaId: null, entregueEm: null, fotos: [], itens, ...dados,
  };
};

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
type Corpo = DadosDoPedido & { versao: number };
let api: Record<string, (corpo: Corpo) => Response | Promise<Response>>;
beforeEach(() => {
  api = {
    'GET /api/sessao': () => ok({ usuario: ANA }), 'GET /api/catalogo': () => ok({ produtos: PRODUTOS }), 'GET /api/catalogo/unidades': () => ok({ unidades: UNIDADES }),
    'GET /api/opcoes-de-entrega': () => ok(OPCOES),
    'POST /api/pedidos': ({ itensDigitados = [] }) => ok({ pedido: pedidoCom(itensDigitados.map(({ nome, quantidade }, i) => itemDe({ id: `i${i}`, nome, nomeDigitado: nome, quantidade }))), repetido: false }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method, body }: RequestInit) => api[`${method} ${url}`](body ? JSON.parse(body as string) : undefined)));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ESCREVER = '/cliente/catalogo/escrever/';
const REVISAR = '/cliente/catalogo/revisar/';
function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  const { rerender } = render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
  return (outro: React.ReactNode, para: string) => {
    window.history.replaceState(null, '', para);
    rerender(<Area>{outro}</Area>);
  };
}
const ITEM = { chave: 'c1', nome: 'Jiló', unidadeId: 'u1', unidade: 'Caixa', aceitaFracao: false, quantidade: 2, observacao: 'bem verde' };
const guardar = (dados: object = {}) =>
  localStorage.setItem('rascunho', JSON.stringify({
    usuarioId: 'a', em: Date.now(), valor: { id: 'r1', dataEntrega: null, enderecoId: null, observacao: '', itens: [], digitados: [ITEM], tentado: false, mudou: false, ...dados },
  }));
const salvo = () => JSON.parse(localStorage.getItem('rascunho') ?? 'null')?.valor;
const botao = (name: string) => screen.getByRole('button', { name });
const mudar = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const campoNome = () => screen.findByLabelText('Nome do produto');
const unidade = () => screen.getByLabelText('Unidade');
const quantidade = () => screen.getByLabelText(/^Quantidade de/);
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const enviados = (metodo: string) =>
  vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === metodo).map(([, opcoes]) => opcoes!.body && JSON.parse(opcoes!.body as string));

test('da busca vazia ao catálogo: o nome já vem, nada é enviado, o toque duplo não repete, e a busca é limpa', async () => {
  const irPara = abrir(<Catalogo />, '/cliente/catalogo/');
  mudar(await screen.findByLabelText('Buscar produto'), ' Jiló ');
  expect(screen.getByRole('link', { name: 'Não encontrei o produto' })).toBeInTheDocument();
  irPara(<EscreverItem />, ESCREVER);
  expect(await campoNome()).toHaveValue('Jiló');
  expect(quantidade()).toHaveValue('1');
  mudar(unidade(), 'u1');
  fireEvent.click(botao('Aumentar Jiló'));
  mudar(screen.getByLabelText('Observação (opcional)'), ' bem  verde ');
  fireEvent.click(botao('Colocar no pedido'));
  fireEvent.click(botao('Colocar no pedido'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/catalogo/'));
  expect(router.replace).toHaveBeenCalledTimes(1);
  expect(salvo()).toMatchObject({ itens: [], digitados: [{ ...ITEM, chave: expect.any(String) }] });
  expect(enviados('POST')).toEqual([]);
  irPara(<Catalogo />, '/cliente/catalogo/');
  expect(await screen.findByText('Jiló entrou no pedido.')).toBeInTheDocument();
  expect(screen.getByLabelText('Buscar produto')).toHaveValue('');
  expect(screen.getByRole('link', { name: 'Revisar pedido (1 item)' })).toBeInTheDocument();
  fireEvent.click(botao('Aumentar Tomate, Caixa'));
  expect(await screen.findByRole('link', { name: 'Revisar pedido (2 itens)' })).toBeInTheDocument();
});

test('escrever: o que falta é apontado, com o foco no campo, e nada entra', async () => {
  abrir(<EscreverItem />, ESCREVER);
  const nome = await campoNome();
  for (const vazio of ['', '  ', '--']) {
    mudar(nome, vazio);
    fireEvent.click(botao('Colocar no pedido'));
    await waitFor(() => expect(nome).toHaveFocus());
    expect(nome).toHaveAccessibleDescription('Escreva o nome do produto.');
  }
  mudar(nome, 'Jiló');
  fireEvent.click(botao('Colocar no pedido'));
  await waitFor(() => expect(unidade()).toHaveFocus());
  expect(unidade()).toHaveAccessibleDescription('Escolha a unidade.');
  expect([salvo(), router.replace.mock.calls]).toEqual([undefined, []]);
});

test('trocar a unidade confere a quantidade de novo, e a que entra é sempre a que está escrita', async () => {
  abrir(<EscreverItem />, ESCREVER);
  mudar(await campoNome(), 'Jiló');
  // Antes da unidade, quebrada ainda pode estar certa.
  mudar(quantidade(), '2,5');
  fireEvent.blur(quantidade());
  mudar(unidade(), 'u1');
  await waitFor(() => expect(quantidade()).toHaveAccessibleDescription('Use um número inteiro, como 2.'));
  fireEvent.click(botao('Colocar no pedido'));
  await waitFor(() => expect(quantidade()).toHaveFocus());
  expect(salvo()).toBeUndefined();
  // Errada para Caixa, e certa para Kg.
  mudar(quantidade(), '3,5');
  mudar(unidade(), 'u2');
  expect(quantidade()).toHaveValue('3,5');
  expect(quantidade()).not.toHaveAttribute('aria-invalid');
  // Continua errada nas duas.
  mudar(quantidade(), 'x');
  mudar(unidade(), 'u1');
  expect(quantidade()).toHaveValue('x');
  expect(quantidade()).toHaveAttribute('aria-invalid', 'true');
  mudar(quantidade(), '4,25');
  mudar(unidade(), 'u2');
  fireEvent.click(botao('Colocar no pedido'));
  await waitFor(() => expect(salvo()?.digitados[0]).toMatchObject({ quantidade: 4.25, unidade: 'Kg', aceitaFracao: true }));
});

test('sem as unidades, pede internet; menos de 1 não zera a quantidade', async () => {
  api['GET /api/catalogo/unidades'] = semRede;
  abrir(<EscreverItem />, ESCREVER);
  expect(await screen.findByText('Para escolher a unidade, conecte à internet.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Colocar no pedido' })).toBeNull();
  cleanup();
  api['GET /api/catalogo/unidades'] = () => ok({ unidades: UNIDADES });
  abrir(<EscreverItem />, ESCREVER);
  await campoNome();
  fireEvent.click(botao('Diminuir produto'));
  expect(quantidade()).toHaveValue('1');
});

test('revisar só com escrito à mão: muda, conta como preço a confirmar e vai sem a chave', async () => {
  guardar();
  abrir(<RevisarPedido />, REVISAR);
  await screen.findByRole('button', { name: 'Enviar pedido' });
  expect(texto()).toContain('JilóCaixaObservação: bem verde');
  expect(texto()).toMatch(/Preço a confirmar$/);
  mudar(screen.getByLabelText('Quantidade de Jiló, Caixa'), '2,5');
  fireEvent.click(botao('Enviar pedido'));
  expect(enviados('POST')).toEqual([]);
  mudar(screen.getByLabelText('Quantidade de Jiló, Caixa'), '3');
  await waitFor(() => expect(salvo().digitados[0].quantidade).toBe(3));
  await waitFor(() => expect(salvo().enderecoId).toBe('e1'));
  fireEvent.click(botao('Enviar pedido'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/cliente/pedidos/ver/?id=p1'));
  expect(enviados('POST')).toEqual([
    { id: 'r1', dataEntrega: '2026-12-28', enderecoId: 'e1', observacao: '', itens: [], itensDigitados: [{ nome: 'Jiló', unidadeId: 'u1', quantidade: 3, observacao: 'bem verde' }] },
  ]);
  expect(salvo()).toBeUndefined();
});

test('revisar: tirar o do catálogo não apaga o escrito; unidade que saiu mostra o que fazer e nada some', async () => {
  guardar({ itens: [{ produtoUnidadeId: 'cx', quantidade: 1, nome: 'Tomate', unidade: 'Caixa' }] });
  abrir(<RevisarPedido />, REVISAR);
  await screen.findByRole('button', { name: 'Enviar pedido' });
  expect(texto()).toContain('Total até agora R$ 75,001 item com preço a confirmar');
  fireEvent.click(botao('Tirar Tomate, Caixa'));
  await waitFor(() => expect(salvo()).toMatchObject({ itens: [], digitados: [ITEM] }));
  await waitFor(() => expect(salvo().enderecoId).toBe('e1'));
  const mensagem = 'A unidade Caixa não está mais disponível. Tire Jiló do pedido e escreva de novo.';
  api['POST /api/pedidos'] = () => recusa(409, 'UNIDADE_INDISPONIVEL', mensagem, 'itensDigitados');
  fireEvent.click(botao('Enviar pedido'));
  expect((await screen.findByRole('alert')).textContent).toBe(mensagem);
  expect(salvo()).toMatchObject({ id: 'r1', tentado: false, digitados: [ITEM] });
  fireEvent.click(botao('Tirar Jiló, Caixa'));
  expect(await screen.findByText('Seu pedido está vazio.')).toBeInTheDocument();
  expect(salvo()).toBeUndefined();
});

test('escrito mudado depois de a resposta se perder: avisa que foi sem as últimas mudanças', async () => {
  guardar({ dataEntrega: '2026-12-28', enderecoId: 'e1' });
  abrir(<RevisarPedido />, REVISAR);
  await screen.findByRole('button', { name: 'Enviar pedido' });
  api['POST /api/pedidos'] = semRede;
  fireEvent.click(botao('Enviar pedido'));
  await screen.findByRole('alert');
  fireEvent.click(botao('Aumentar Jiló, Caixa'));
  await waitFor(() => expect(salvo()).toMatchObject({ mudou: true, digitados: [{ quantidade: 3 }] }));
  api['POST /api/pedidos'] = () => ok({ pedido: pedidoCom([itemDe({})]), repetido: true });
  fireEvent.click(botao('Enviar pedido'));
  expect(await screen.findByText('Este pedido já tinha sido enviado, sem as últimas mudanças. Confira como ficou.')).toBeInTheDocument();
});

const RECUSADO = itemDe({ id: 'i4', nome: 'Caqui', nomeDigitado: 'Caqui', situacao: 'recusado', motivoDaRecusa: 'Não achamos esta semana', editado: true,
  mudancas: [{ qtdAntes: 2, qtdDepois: 0, precoAntesCentavos: null, precoDepoisCentavos: null, motivo: 'Não achamos esta semana', em: '2026-12-27T19:00:00.000Z' }],
});
const LIGADO = itemDe({ id: 'i2', produtoUnidadeId: 'v1', nome: 'Jiló', situacao: 'ok', precoCentavos: 4000, subtotalCentavos: 8000, observacao: 'bem verde' });
const ACEITO = itemDe({ id: 'i3', nome: 'Uva', nomeDigitado: 'Uva', situacao: 'ok' });

test('pedido: cada situação com o seu texto; cancelado não espera mais nada', async () => {
  api['GET /api/pedidos/p1'] = () => ok({ pedido: pedidoCom([itemDe({}), LIGADO, ACEITO, RECUSADO]) });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Nota 0007');
  const textos = () => within(screen.getByRole('region', { name: 'Itens' })).getAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '));
  expect(textos()).toEqual([
    'giloCaixa: 2Aguardando confirmaçãoPreço a confirmar', 'JilóVocê escreveu: giloCaixa: 2 × R$ 40,00Observação: bem verdeR$ 80,00', 'UvaCaixa: 2Preço a confirmar',
    'CaquiCaixa: 2Não atendidoMotivo: Não achamos esta semana',
  ]);
  expect(texto()).toContain('Total até agora R$ 80,002 itens com preço a confirmar');
  cleanup();
  api['GET /api/pedidos/p1'] = () => ok({ pedido: pedidoCom([itemDe({}), RECUSADO], { situacao: 'cancelado', podeAlterar: false }) });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByText('Nota 0007');
  expect(textos()).toEqual(['giloCaixa: 2Preço a confirmar', 'CaquiCaixa: 2Não atendidoMotivo: Não achamos esta semana']);
});

test('pedido só com recusados: total zero, cancelar continua e alterar some', async () => {
  api['GET /api/pedidos/p1'] = () => ok({ pedido: pedidoCom([RECUSADO]) });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  expect(await screen.findByRole('button', { name: 'Cancelar pedido' })).toBeInTheDocument();
  expect(texto()).toContain('Total R$ 0,00');
  expect(screen.queryByRole('link', { name: 'Alterar pedido' })).toBeNull();
  cleanup();
  abrir(<AlterarPedido />, '/cliente/pedidos/alterar/?pedido=p1');
  expect(await screen.findByText('Este pedido não pode mais ser mudado.')).toBeInTheDocument();
});

test('alterar: o recusado não aparece nem vai no corpo; aguardando, ligado e aceito mudam e saem', async () => {
  api['GET /api/pedidos/p1'] = () => ok({ pedido: pedidoCom([itemDe({}), LIGADO, ACEITO, RECUSADO]) });
  api['PUT /api/pedidos/p1'] = () => ok({ pedido: pedidoCom([RECUSADO]) });
  abrir(<AlterarPedido />, '/cliente/pedidos/alterar/?pedido=p1');
  fireEvent.click(await screen.findByRole('button', { name: 'Aumentar gilo, Caixa' }));
  expect(texto()).not.toContain('Caqui');
  expect(texto()).toContain('Observação: bem verde');
  fireEvent.click(botao('Aumentar Jiló, Caixa'));
  fireEvent.click(botao('Tirar Uva, Caixa'));
  expect(texto()).toContain('Total até agora R$ 120,001 item com preço a confirmar');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(enviados('PUT')).toEqual([{ versao: 1, observacao: '', itens: [{ id: 'i1', quantidade: 3 }, { id: 'i2', quantidade: 3 }] }]));
});

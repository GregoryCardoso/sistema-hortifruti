// @vitest-environment jsdom
// Notas do admin: achar, ver, editar item, confirmar, reabrir e cancelar, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { EdicaoDoItem, ItemDoPedido, NotaDaLista, NotaDoAdmin } from '@/types/api';
import CancelarNota from './cancelar/CancelarNota';
import EditarItem from './item/EditarItem';
import ListaDeNotas from './ListaDeNotas';
import MudarPedido from './pedido/MudarPedido';
import VerNota from './ver/VerNota';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const TIO = { id: '1', nome: 'Tio', papel: 'admin' };
const itemDe = (dados: Partial<ItemDoPedido>): ItemDoPedido => ({
  id: 'i1', produtoUnidadeId: 'cx', nome: 'Tomate', unidade: 'Caixa', conteudo: '20 kg', aceitaFracao: false, quantidadePedida: dados.quantidade ?? 10, quantidade: 10, precoCentavos: 7500,
  subtotalCentavos: 75000, situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false, mudancas: [], ...dados,
});
const COUVE = itemDe({ id: 'i2', produtoUnidadeId: 'mo', nome: 'Couve', unidade: 'Molho', conteudo: null, quantidade: 3, precoCentavos: null, subtotalCentavos: null });
const GILO = itemDe({ id: 'i3', produtoUnidadeId: null, nome: 'gilo', conteudo: null, quantidade: 2, precoCentavos: null, subtotalCentavos: null, situacao: 'aguardando', nomeDigitado: 'gilo' });
const EM = '2026-12-27T18:00:00.000Z';
const CRIADA: NotaDoAdmin['historico'][number] = { antes: null, depois: 'aberta', pedidoId: null, motivo: null, automatico: false, por: 'Ana', em: EM };
// Como no servidor: total, pendências e "sem itens" saem dos itens dos pedidos que valem.
function notaCom(itens: ItemDoPedido[], dados: Partial<NotaDoAdmin> = {}): NotaDoAdmin {
  const pedidos = dados.pedidos ?? [{ id: 'p1', criadoEm: EM, criadoPor: 'Ana', versao: 1, status: 'enviado' as const, observacao: null, itens }];
  const valem = pedidos.filter((p) => p.status === 'enviado').flatMap((p) => p.itens).filter((i) => i.situacao !== 'recusado' && i.quantidade > 0);
  return {
    id: 'n1', numero: 152, cliente: 'Mercado do João', endereco: 'Rua 1', dataEntrega: '2026-12-28', status: 'aberta', totalCentavos: valem.reduce((soma, i) => soma + (i.subtotalCentavos ?? 0), 0),
    pendencias: valem.filter((i) => i.situacao === 'aguardando' || i.precoCentavos === null).length, marca: 'm1', motivoCancelamento: null, semItens: valem.length === 0, historico: [CRIADA], pedidos, ...dados,
  };
}
const daLista = ({ id, numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias }: NotaDoAdmin): NotaDaLista => ({ id, numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias });

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));
let nota: NotaDoAdmin;
type Resposta = Response | Promise<Response>;
let api: Record<string, (corpo: never) => Resposta>;
beforeEach(() => {
  // O jsdom não tem o `<dialog>` completo.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  nota = notaCom([itemDe({})]);
  const mudou = () => recusa(409, 'NOTA_MUDOU', 'Esta nota mudou depois que você abriu. Veja como ficou antes de continuar.');
  const responder = (dados: Partial<NotaDoAdmin>) => ok({ nota: (nota = { ...nota, ...dados }) });
  api = {
    'GET /api/sessao': () => ok({ usuario: TIO }), 'GET /api/clientes': () => ok({ clientes: [{ id: 'c1', nome: 'Mercado do João', telefone: '1', ativo: true, enderecosAtivos: 1 }] }),
    'GET /api/notas': () => ok({ notas: [daLista(nota)], temMais: false }), 'GET /api/notas/n1': () => ok({ nota }),
    'PUT /api/notas/itens/i1': ({ quantidade, precoCentavos = 7500 }: EdicaoDoItem) => {
      const itens = nota.pedidos[0].itens.map((i) => (i.id === 'i1' ? { ...i, quantidade, precoCentavos, subtotalCentavos: quantidade * precoCentavos, editado: true } : i));
      return ok({ nota: (nota = notaCom(itens)) });
    },
    'POST /api/notas/n1/confirmar': ({ marca }: { marca: string }) => (marca === nota.marca ? responder({ status: 'confirmada' }) : mudou()),
    'POST /api/notas/n1/reabrir': () => responder({ status: 'aberta' }),
    'POST /api/notas/n1/cancelar': ({ marca, motivo }: { marca: string; motivo: string }) =>
      motivo.trim() === '' ? recusa(400, 'CAMPO_OBRIGATORIO', 'Preencha este campo.', 'motivo') : marca === nota.marca ? responder({ status: 'cancelada', motivoCancelamento: motivo }) : mudou(),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method, body }: RequestInit) => api[`${method} ${url.split('?')[0]}`]((body ? JSON.parse(body as string) : undefined) as never)));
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
const abrirNotas = () => abrir(<ListaDeNotas />, '/equipe/notas/');
const abrirNota = async () => {
  const tela = abrir(<VerNota />, '/equipe/notas/ver/?id=n1');
  await screen.findByRole('heading', { name: 'Nota 0152' });
  return tela;
};
const abrirItem = async (id = 'i1') => {
  abrir(<EditarItem />, `/equipe/notas/item/?nota=n1&id=${id}`);
  await screen.findByRole('button', { name: 'Salvar' });
};
const abrirCancelar = async () => {
  abrir(<CancelarNota />, '/equipe/notas/cancelar/?nota=n1');
  await screen.findByLabelText('Motivo');
};
const botao = (name: string) => screen.getByRole('button', { name });
const mudar = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const chamadas = (metodo: string) => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === metodo);
const enviados = (metodo = 'POST') => chamadas(metodo).map(([url, opcoes]) => [url, opcoes!.body && JSON.parse(opcoes!.body as string)]);
const filtros = () => chamadas('GET').map(([url]) => String(url)).filter((url) => url.startsWith('/api/notas?')).at(-1);

test('notas: cartão com tudo, vazia, e o aviso de que há mais', async () => {
  const cancelada = { ...daLista(notaCom([COUVE], { status: 'cancelada' })), id: 'n2', numero: 9 };
  api['GET /api/notas'] = () => ok({ notas: [daLista(notaCom([itemDe({}), COUVE, GILO])), cancelada], temMais: true });
  abrirNotas();
  const cartoes = await screen.findAllByRole('listitem');
  expect(within(screen.getByRole('main')).getAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '))).toEqual([
    'Mercado do JoãoNota 0152Entrega segunda, 28/12Rua 1Total até agora R$ 750,00Aberta2 pendências', 'Mercado do JoãoNota 0009Entrega segunda, 28/12Rua 1Total até agora R$ 0,00Cancelada',
  ]);
  expect(cartoes.length).toBeGreaterThan(0);
  expect(screen.getByRole('link', { name: /Nota 0152/ })).toHaveAttribute('href', expect.stringContaining('id=n1'));
  expect(texto()).toContain('Aparecem só 2 notas. Use os filtros para achar as outras.');
  cleanup();
  api['GET /api/notas'] = () => ok({ notas: [], temMais: false });
  abrirNotas();
  expect(await screen.findByText('Nenhuma nota encontrada.')).toBeInTheDocument();
});

test('notas: os filtros vão para a API, continuam ao voltar, e o número vale sozinho; a lista anterior fica até a nova chegar', async () => {
  const { rerender } = abrirNotas();
  await screen.findByRole('link', { name: /Nota 0152/ });
  expect(filtros()).toBe('/api/notas?status=todas');
  expect(within(screen.getByLabelText('Situação')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Todas', 'Em andamento', 'Atrasadas', 'Aberta', 'Confirmada', 'Em rota', 'Entregue', 'Cancelada']);
  await screen.findByRole('option', { name: 'Mercado do João' });
  mudar(screen.getByLabelText('Situação'), 'atrasadas');
  mudar(screen.getByLabelText('Data da entrega'), '2026-12-28');
  mudar(screen.getByLabelText('Cliente'), 'c1');
  await waitFor(() => expect(filtros()).toBe('/api/notas?status=atrasadas&data=2026-12-28&clienteId=c1'));
  let soltar: (chegou: Response) => void = () => {};
  api['GET /api/notas'] = () => new Promise<Response>((resolve) => (soltar = resolve));
  const numero = screen.getByLabelText('Número da nota');
  mudar(numero, 'n 0152');
  expect(numero).toHaveValue('0152');
  expect(numero).toHaveAccessibleDescription('Procurando só pelo número.');
  await waitFor(() => expect(filtros()).toBe('/api/notas?numero=0152'));
  expect(screen.getByRole('link', { name: /Nota 0152/ })).toBeInTheDocument();
  soltar(ok({ notas: [], temMais: false }));
  expect(await screen.findByText('Nenhuma nota encontrada.')).toBeInTheDocument();
  rerender(<Area><VerNota /></Area>);
  rerender(<Area><ListaDeNotas /></Area>);
  expect(screen.getByLabelText('Número da nota')).toHaveValue('0152');
  expect(screen.getByLabelText('Situação')).toHaveValue('atrasadas');
});

test('nota: pedidos, itens em cada situação, mudanças com autor, total e histórico', async () => {
  const editado = itemDe({
    quantidadePedida: 10, quantidade: 5, subtotalCentavos: 37500, editado: true,
    mudancas: [{ qtdAntes: 10, qtdDepois: 5, precoAntesCentavos: 7500, precoDepoisCentavos: 7500, motivo: 'Faltou', em: '2026-12-27T19:00:00.000Z', por: 'Tio' }],
  });
  const removido = { ...COUVE, quantidade: 0, editado: true };
  const recusado = { ...GILO, id: 'i4', nome: 'Caqui', nomeDigitado: 'Caqui', situacao: 'recusado' as const, motivoDaRecusa: 'Não achamos' };
  const enviado = { id: 'p1', criadoEm: EM, criadoPor: 'Ana', versao: 1, status: 'enviado' as const, observacao: 'cedo', itens: [editado, removido, GILO, recusado] };
  nota = notaCom([], {
    pedidos: [enviado, { ...enviado, id: 'p2', status: 'cancelado', observacao: null, itens: [COUVE] }],
    historico: [
      CRIADA, { ...CRIADA, antes: 'aberta', pedidoId: 'p2' }, { ...CRIADA, antes: 'aberta', depois: 'confirmada', por: 'Tio', em: '2026-12-27T22:00:00.000Z' }, { ...CRIADA, antes: 'confirmada', por: 'Tio' },
    ],
  });
  await abrirNota();
  expect(texto()).toMatch(/^AbertaNota 0152Mercado do JoãoEntrega segunda, 28\/12Rua 1Pedido de 27\/12, 15:00, por AnaObservação: cedo/);
  const [primeiro, segundo] = screen.getAllByRole('region', { name: 'Pedido de 27/12, 15:00, por Ana' });
  const linhas = (regiao: HTMLElement) => within(regiao).getAllByRole('listitem').map((li) => li.textContent!.replaceAll('\u00a0', ' '));
  expect(linhas(primeiro)).toEqual([
    'TomateCaixa (20 kg): 5 × R$ 75,00R$ 375,00Pedido: 10. Ficou: 5.De 10 para 5. Motivo: Faltou. Tio, 27/12, 16:00Editar item', 'CouveMolhoRemovidoPedido: 3.Editar item',
    'giloCaixa: 2Aguardando confirmaçãoResolver item', 'CaquiCaixa: 2Não atendidoMotivo: Não achamos.',
  ]);
  expect(linhas(segundo)).toEqual(['CouveMolho: 3Sem preço']);
  // Só o pedido que vale.
  expect(within(primeiro).getByRole('link', { name: 'Mudar pedido de 27/12, 15:00, por Ana' })).toHaveAttribute('href', expect.stringMatching(/\/equipe\/notas\/pedido\/?\?nota=n1&id=p1/));
  expect(within(segundo).queryByRole('link')).toBeNull();
  expect(segundo).toHaveTextContent('Cancelado');
  expect(screen.getByRole('link', { name: 'Editar item: Tomate, Caixa' })).toHaveAttribute('href', expect.stringMatching(/\/equipe\/notas\/item\/?\?nota=n1&id=i1/));
  expect(screen.getByRole('link', { name: 'Resolver item: gilo, Caixa' })).toHaveAttribute('href', expect.stringContaining('/equipe/hoje/item'));
  expect(texto()).toContain('Total até agora R$ 375,001 item com preço a confirmarControle interno, sem valor fiscalPara confirmar, falta resolver ou pôr preço em 1 item.Ver preços do diaCancelar nota');
  expect(screen.queryByRole('button', { name: 'Confirmar nota' })).toBeNull();
  expect(texto()).toMatch(/HistóricoCriada por Ana em 27\/12, 15:00Pedido cancelado por Ana em 27\/12, 15:00Confirmada por Tio em 27\/12, 19:00Reaberta por Tio em 27\/12, 15:00$/);
});

test('histórico: reaberta por um pedido novo da equipe diz de quem foi, e a reaberta pelo admin continua igual', async () => {
  const passo = { antes: 'confirmada', depois: 'aberta', pedidoId: null, motivo: null, em: '2026-12-27T22:30:00.000Z' } as const;
  nota = { ...nota, historico: [CRIADA, { ...passo, automatico: true, por: 'Ana' }, { ...passo, automatico: false, por: 'Tio' }] };
  await abrirNota();
  expect(texto()).toMatch(/Reaberta por um pedido novo, de Ana, em 27\/12, 19:30Reaberta por Tio em 27\/12, 19:30$/);
});

test('nota: cada status só tem as suas ações', async () => {
  const [EDITAR, MUDAR] = ['Editar item: Tomate, Caixa', 'Mudar pedido de 27/12, 15:00, por Ana'];
  const acoes = async (dados: Partial<NotaDoAdmin>, itens = [itemDe({})]) => {
    cleanup();
    nota = notaCom(itens, dados);
    await abrirNota();
    return ['Confirmar nota', 'Reabrir nota'].filter((name) => screen.queryByRole('button', { name })).concat(['Cancelar nota', EDITAR, MUDAR].filter((name) => screen.queryByRole('link', { name })));
  };
  expect(await acoes({})).toEqual(['Confirmar nota', 'Cancelar nota', EDITAR, MUDAR]);
  expect(await acoes({}, [itemDe({ quantidade: 0 })])).toEqual(['Cancelar nota', EDITAR, MUDAR]);
  expect(texto()).toContain('Nenhum item para entregar. Se for o caso, cancele a nota.');
  expect(await acoes({ status: 'confirmada' })).toEqual(['Reabrir nota', 'Cancelar nota', EDITAR]);
  expect(await acoes({ status: 'em_rota' })).toEqual(['Cancelar nota', EDITAR]);
  expect(await acoes({ status: 'entregue' })).toEqual([EDITAR]);
  expect(await acoes({ status: 'cancelada', motivoCancelamento: 'Faltou mercadoria' })).toEqual([]);
  expect(texto()).toMatch(/^CanceladaNota 0152Motivo: Faltou mercadoria\./);
});

test('confirmar: pergunta com o total, recusa na pergunta e nota nova ao fechar; dando certo, volta a Notas', async () => {
  await abrirNota();
  fireEvent.click(botao('Confirmar nota'));
  const pergunta = screen.getByRole('dialog', { name: 'Confirmar a nota 0152?' });
  expect(pergunta).toHaveAccessibleDescription(/^Total R\$\s750,00\. O cliente não poderá mais mudar o pedido\.$/);
  // Outra pessoa mudou a nota.
  nota = { ...notaCom([itemDe({ quantidade: 9, subtotalCentavos: 67500 })]), marca: 'm2' };
  fireEvent.click(botao('Sim, confirmar'));
  expect(await within(pergunta).findByText(/^Esta nota mudou depois que você abriu/)).toBeInTheDocument();
  expect(texto()).toContain('Total R$ 750,00');
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
  await waitFor(() => expect(texto()).toContain('Total R$ 675,00'));
  fireEvent.click(botao('Confirmar nota'));
  fireEvent.click(botao('Sim, confirmar'));
  fireEvent.click(botao('Sim, confirmar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/notas/'));
  expect(enviados()).toEqual([['/api/notas/n1/confirmar', { marca: 'm1' }], ['/api/notas/n1/confirmar', { marca: 'm2' }]]);
});

test('confirmar: a nota buscada de novo com a pergunta aberta não troca o que o admin viu', async () => {
  await abrirNota();
  fireEvent.click(botao('Confirmar nota'));
  const pergunta = screen.getByRole('dialog');
  // Outro pedido entrou, e a pessoa volta para o app.
  nota = { ...notaCom([itemDe({ quantidade: 20, subtotalCentavos: 150000 })]), marca: 'm2' };
  fireEvent(window, new Event('visibilitychange'));
  await waitFor(() => expect(texto()).toContain('Total R$ 1.500,00'));
  expect(pergunta).toHaveAccessibleDescription(/^Total R\$\s750,00\./);
  fireEvent.click(botao('Sim, confirmar'));
  expect(await within(pergunta).findByText(/^Esta nota mudou depois que você abriu/)).toBeInTheDocument();
  expect(enviados()).toEqual([['/api/notas/n1/confirmar', { marca: 'm1' }]]);
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
  fireEvent.click(botao('Confirmar nota'));
  await waitFor(() => expect(pergunta).toHaveAccessibleDescription(/^Total R\$\s1\.500,00\./));
});

test('reabrir fica na nota, avisa, põe o foco no título e já deixa confirmar de novo', async () => {
  nota = notaCom([itemDe({})], { status: 'confirmada' });
  await abrirNota();
  fireEvent.click(botao('Reabrir nota'));
  expect(screen.getByRole('dialog', { name: 'Reabrir a nota 0152?' })).toHaveAccessibleDescription('O cliente volta a poder mudar o pedido, se ainda estiver no prazo.');
  fireEvent.click(botao('Sim, reabrir'));
  expect(await screen.findByText('Nota reaberta.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Nota 0152' })).toHaveFocus());
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar nota' }));
  fireEvent.click(botao('Sim, confirmar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/notas/'));
});

test('nota que não existe mostra a saída nas quatro telas', async () => {
  api['GET /api/notas/n1'] = () => recusa(404, 'NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
  for (const [tela, endereco] of [
    [<VerNota key="1" />, 'ver/?id=n1'], [<VerNota key="2" />, 'ver/'], [<EditarItem key="3" />, 'item/?nota=n1&id=i1'], [<EditarItem key="4" />, 'item/?nota=n1'], [<CancelarNota key="5" />, 'cancelar/?nota=n1'], [<CancelarNota key="6" />, 'cancelar/'],
    [<MudarPedido key="7" />, 'pedido/?nota=n1&id=p1'], [<MudarPedido key="8" />, 'pedido/?nota=n1'],
  ] as const) {
    abrir(tela, `/equipe/notas/${endereco}`);
    expect(await screen.findByText('Nota não encontrada.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver notas' })).toBeInTheDocument();
    cleanup();
  }
});

test('editar: abre com o que vale, o total acompanha, e vai o que foi visto', async () => {
  await abrirItem();
  expect(texto()).toMatch(/^TomateCaixa \(20 kg\)Pedido: 10Mercado do JoãoNota 0152Quantidade/);
  const [quantidade, preco, motivo] = [screen.getByLabelText('Quantidade de Tomate, Caixa'), screen.getByLabelText('Preço de 1 Caixa, em R$'), screen.getByLabelText('Motivo')];
  expect([quantidade, preco, motivo].map((el) => (el as HTMLInputElement).value)).toEqual(['10', '75,00', '']);
  expect(motivo).toHaveAccessibleDescription('O cliente vai ver este texto.');
  mudar(quantidade, '5');
  mudar(preco, '70,5');
  expect(texto()).toContain('Total do item: R$ 352,50');
  mudar(motivo, 'Faltou');
  fireEvent.click(botao('Salvar'));
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/notas/ver/?id=n1'));
  expect(enviados('PUT')).toEqual([['/api/notas/itens/i1', { quantidade: 5, quantidadeVista: 10, precoCentavos: 7050, precoVistoCentavos: 7500, motivo: 'Faltou' }]]);
});

test('editar: remover pelo botão e pelo −, devolver, e quantidade errada não vai', async () => {
  await abrirItem();
  const campo = () => screen.getByLabelText('Quantidade de Tomate, Caixa');
  mudar(campo(), '2,5');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(campo()).toHaveFocus());
  expect(enviados('PUT')).toEqual([]);
  fireEvent.click(botao('Remover item'));
  const vaiSair = 'Este item vai sair da entrega e aparecer como removido.';
  expect(screen.getByText(vaiSair).parentElement).toHaveFocus();
  expect(campo()).toHaveValue('');
  expect(screen.queryByRole('button', { name: 'Remover item' })).toBeNull();
  fireEvent.click(botao('Aumentar Tomate, Caixa'));
  expect(campo()).toHaveValue('1');
  expect(screen.queryByText(vaiSair)).toBeNull();
  fireEvent.click(botao('Diminuir Tomate, Caixa'));
  expect(screen.getByText(vaiSair)).toBeInTheDocument();
  mudar(screen.getByLabelText('Motivo'), 'Acabou');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(enviados('PUT')).toEqual([['/api/notas/itens/i1', { quantidade: 0, quantidadeVista: 10, precoCentavos: 7500, precoVistoCentavos: 7500, motivo: 'Acabou' }]]));
});

test('editar item sem preço: vazio não vai; com nota confirmada, o erro fica no campo do preço', async () => {
  nota = notaCom([itemDe({}), COUVE]);
  api['PUT /api/notas/itens/i2'] = () => recusa(409, 'PRECO_OBRIGATORIO', 'Esta nota já foi confirmada. Ponha também o preço.', 'precoCentavos');
  await abrirItem('i2');
  expect(texto()).toContain('Total do item: sem preço');
  fireEvent.click(botao('Aumentar Couve, Molho'));
  fireEvent.click(botao('Salvar'));
  const preco = screen.getByLabelText('Preço de 1 Molho, em R$');
  await waitFor(() => expect(preco).toHaveAccessibleDescription('Esta nota já foi confirmada. Ponha também o preço.'));
  await waitFor(() => expect(preco).toHaveFocus());
  expect(enviados('PUT')).toEqual([['/api/notas/itens/i2', { quantidade: 4, quantidadeVista: 3, motivo: '' }]]);
});

test('editar: preço que havia não pode ficar vazio, e o motivo vazio é recusado no campo', async () => {
  await abrirItem();
  const preco = screen.getByLabelText('Preço de 1 Caixa, em R$');
  mudar(preco, '');
  fireEvent.click(botao('Salvar'));
  expect(preco).toHaveFocus();
  expect(preco).toHaveAccessibleDescription('Digite o preço.');
  expect(enviados('PUT')).toEqual([]);
  mudar(preco, '70');
  api['PUT /api/notas/itens/i1'] = () => recusa(400, 'CAMPO_OBRIGATORIO', 'Preencha este campo.', 'motivo');
  fireEvent.click(botao('Salvar'));
  const motivo = screen.getByLabelText('Motivo');
  await waitFor(() => expect(motivo).toHaveFocus());
  expect(motivo).toHaveAccessibleDescription('Preencha este campo. O cliente vai ver este texto.');
  api['PUT /api/notas/itens/i1'] = () => recusa(400, 'SEM_MUDANCA', 'Mude a quantidade ou o preço.', 'quantidade');
  fireEvent.click(botao('Salvar'));
  expect(await screen.findByText('Mude a quantidade ou o preço.')).toBeInTheDocument();
});

test('editar: "Ver como ficou" traz o item novo e guarda o motivo; sem internet, tudo que foi digitado fica', async () => {
  await abrirItem();
  mudar(screen.getByLabelText('Quantidade de Tomate, Caixa'), '5');
  mudar(screen.getByLabelText('Motivo'), 'Faltou');
  api['PUT /api/notas/itens/i1'] = semRede;
  fireEvent.click(botao('Salvar'));
  await screen.findByRole('alert');
  expect([screen.getByLabelText('Quantidade de Tomate, Caixa'), screen.getByLabelText('Motivo')].map((el) => (el as HTMLInputElement).value)).toEqual(['5', 'Faltou']);
  api['PUT /api/notas/itens/i1'] = () => recusa(409, 'ITEM_MUDOU', 'Este item mudou depois que você abriu. Veja como ficou antes de salvar.');
  fireEvent.click(botao('Salvar'));
  nota = notaCom([itemDe({ quantidade: 7 })]);
  fireEvent.click(await screen.findByRole('button', { name: 'Ver como ficou' }));
  await waitFor(() => expect(screen.getByLabelText('Quantidade de Tomate, Caixa')).toHaveValue('7'));
  expect(screen.getByLabelText('Motivo')).toHaveValue('Faltou');
});

test('editar e cancelar: o que não dá para mudar mostra a saída para a nota', async () => {
  const enviado = notaCom([itemDe({})]).pedidos[0];
  for (const dados of [{ status: 'cancelada' as const }, { pedidos: [{ ...enviado, status: 'cancelado' as const }] }, { pedidos: [{ ...enviado, itens: [itemDe({ situacao: 'aguardando' })] }] }, { pedidos: [] }]) {
    nota = notaCom([itemDe({})], dados);
    abrir(<EditarItem />, '/equipe/notas/item/?nota=n1&id=i1');
    expect(await screen.findByText('Este item não pode ser mudado.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver nota' })).toHaveAttribute('href', expect.stringContaining('id=n1'));
    cleanup();
  }
  for (const status of ['entregue', 'cancelada'] as const) {
    nota = notaCom([itemDe({})], { status });
    abrir(<CancelarNota />, '/equipe/notas/cancelar/?nota=n1');
    expect(await screen.findByText('Esta nota não pode ser cancelada.')).toBeInTheDocument();
    cleanup();
  }
});

test('cancelar: motivo obrigatório, nota que mudou guarda o motivo, e volta para a nota', async () => {
  await abrirCancelar();
  expect(texto()).toContain('Nota 0152Mercado do JoãoEntrega segunda, 28/12Total R$ 750,00Todos os pedidos desta nota serão cancelados. Não dá para desfazer.');
  const cancelar = () => fireEvent.click(botao('Cancelar nota'));
  cancelar();
  const motivo = () => screen.getByLabelText('Motivo');
  await waitFor(() => expect(motivo()).toHaveFocus());
  expect(motivo()).toHaveAccessibleDescription('Preencha este campo. O cliente vai ver este texto.');
  mudar(motivo(), 'Faltou mercadoria');
  nota = { ...notaCom([itemDe({ quantidade: 9, subtotalCentavos: 67500 })]), marca: 'm2' };
  cancelar();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver como ficou' }));
  await waitFor(() => expect(texto()).toContain('Total R$ 675,00'));
  expect(motivo()).toHaveValue('Faltou mercadoria');
  cancelar();
  cancelar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/notas/ver/?id=n1'));
  expect(enviados().slice(1)).toEqual(['m1', 'm2'].map((marca) => ['/api/notas/n1/cancelar', { marca, motivo: 'Faltou mercadoria' }]));
});

const abrirPedido = async () => {
  abrir(<MudarPedido />, '/equipe/notas/pedido/?nota=n1&id=p1');
  return screen.findByLabelText('Observação (opcional)');
};

test('mudar pedido: abre com a observação de agora, salva uma vez com a versão vista e volta para a nota', async () => {
  nota.pedidos[0] = { ...nota.pedidos[0], versao: 3, observacao: 'cedo' };
  api['PUT /api/notas/pedidos/p1'] = () => ok({ nota });
  const campo = await abrirPedido();
  expect(campo).toHaveValue('cedo');
  expect(texto()).toBe('Mercado do JoãoNota 0152Pedido de 27/12, 15:00, por AnaObservação (opcional)SalvarCancelar pedidoMotivoO cliente vai ver este texto.Cancelar pedidoCancelar este pedido?É o único pedido: a nota também será cancelada. Não dá para desfazer.Sim, cancelarVoltar');
  mudar(campo, 'Entregar nos fundos');
  fireEvent.click(botao('Salvar'));
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/notas/ver/?id=n1'));
  expect(enviados('PUT')).toEqual([['/api/notas/pedidos/p1', { versao: 3, observacao: 'Entregar nos fundos' }]]);
});

test('mudar pedido: em erro o digitado fica; "Ver como ficou" traz o que outra pessoa salvou e a versão nova', async () => {
  const campo = await abrirPedido();
  mudar(campo, 'nova');
  api['PUT /api/notas/pedidos/p1'] = semRede;
  fireEvent.click(botao('Salvar'));
  await screen.findByRole('alert');
  expect(campo).toHaveValue('nova');
  api['PUT /api/notas/pedidos/p1'] = () => recusa(400, 'TEXTO_LONGO', 'Use no máximo 200 caracteres.', 'observacao');
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(campo).toHaveAccessibleDescription('Use no máximo 200 caracteres.'));
  await waitFor(() => expect(campo).toHaveFocus());
  api['PUT /api/notas/pedidos/p1'] = () => recusa(409, 'PEDIDO_MUDOU', 'Este pedido mudou depois que você abriu. Veja como ficou antes de salvar.');
  fireEvent.click(botao('Salvar'));
  nota = { ...nota, pedidos: [{ ...nota.pedidos[0], versao: 2, observacao: 'de outra pessoa' }] };
  fireEvent.click(await screen.findByRole('button', { name: 'Ver como ficou' }));
  await waitFor(() => expect(screen.getByLabelText('Observação (opcional)')).toHaveValue('de outra pessoa'));
  api['PUT /api/notas/pedidos/p1'] = () => ok({ nota });
  fireEvent.click(botao('Salvar'));
  await waitFor(() => expect(enviados('PUT').at(-1)).toEqual(['/api/notas/pedidos/p1', { versao: 2, observacao: 'de outra pessoa' }]));
});

const motivoDoPedido = () => screen.getByLabelText('Motivo');
const abrirPergunta = () => {
  fireEvent.click(botao('Cancelar pedido'));
  return screen.getByRole('dialog', { name: 'Cancelar este pedido?' });
};

test('cancelar pedido: sem motivo não pergunta; com motivo, cancela uma vez com a versão vista e volta para a nota', async () => {
  nota.pedidos = [{ ...nota.pedidos[0], versao: 3 }, { ...nota.pedidos[0], id: 'p2' }, { ...nota.pedidos[0], id: 'p3', status: 'cancelado' }];
  api['POST /api/notas/pedidos/p1/cancelar'] = () => ok({ nota });
  await abrirPedido();
  mudar(motivoDoPedido(), '  ');
  fireEvent.click(botao('Cancelar pedido'));
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(motivoDoPedido()).toHaveFocus());
  expect(motivoDoPedido()).toHaveAccessibleDescription('Preencha este campo. O cliente vai ver este texto.');
  mudar(motivoDoPedido(), 'Acabou');
  expect(motivoDoPedido()).toHaveAccessibleDescription('O cliente vai ver este texto.');
  // Enter no motivo não salva a observação.
  expect(motivoDoPedido().closest('form')).toBeNull();
  expect(abrirPergunta()).toHaveAccessibleDescription('Os outros pedidos desta nota continuam. Não dá para desfazer.');
  expect(enviados()).toEqual([]);
  fireEvent.click(botao('Sim, cancelar'));
  fireEvent.click(botao('Sim, cancelar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/notas/ver/?id=n1'));
  expect(enviados()).toEqual([['/api/notas/pedidos/p1/cancelar', { versao: 3, motivo: 'Acabou' }]]);
  expect(enviados('PUT')).toEqual([]);
});

test('cancelar pedido: em erro o motivo fica; a volta ao app não troca o que o admin viu, e só "Ver como ficou" traz a versão nova', async () => {
  await abrirPedido();
  mudar(motivoDoPedido(), 'Acabou');
  api['POST /api/notas/pedidos/p1/cancelar'] = semRede;
  let pergunta = abrirPergunta();
  fireEvent.click(botao('Sim, cancelar'));
  await within(pergunta).findByRole('alert');
  expect(motivoDoPedido()).toHaveValue('Acabou');
  expect(screen.queryByRole('button', { name: 'Ver como ficou' })).toBeNull();
  // Outra pessoa mudou o pedido e entrou outro na nota, com a pergunta aberta.
  nota = { ...nota, pedidos: [{ ...nota.pedidos[0], versao: 2, observacao: 'nova' }, { ...nota.pedidos[0], id: 'p2' }] };
  fireEvent(window, new Event('visibilitychange'));
  api['POST /api/notas/pedidos/p1/cancelar'] = ({ versao }: { versao: number }) => (versao === 2 ? ok({ nota }) : recusa(409, 'PEDIDO_MUDOU', 'Este pedido mudou depois que você abriu. Veja como ficou antes de cancelar.'));
  await waitFor(() => expect(botao('Sim, cancelar')).toBeEnabled());
  fireEvent.click(botao('Sim, cancelar'));
  expect(await within(pergunta).findByText(/^Este pedido mudou depois que você abriu/)).toBeInTheDocument();
  expect(pergunta).toHaveAccessibleDescription(/^É o único pedido/);
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
  // Fechada a pergunta, a explicação continua ao lado do botão.
  expect(screen.getByRole('button', { name: 'Ver como ficou' }).previousElementSibling).toHaveTextContent('Veja como ficou antes de cancelar.');
  fireEvent.click(botao('Ver como ficou'));
  await waitFor(() => expect(screen.getByLabelText('Observação (opcional)')).toHaveValue('nova'));
  expect(motivoDoPedido()).toHaveValue('Acabou');
  pergunta = abrirPergunta();
  expect(pergunta).toHaveAccessibleDescription(/^Os outros pedidos desta nota continuam/);
  fireEvent.click(botao('Sim, cancelar'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/notas/ver/?id=n1'));
  expect(enviados().map(([, corpo]) => corpo)).toEqual([1, 1, 2].map((versao) => ({ versao, motivo: 'Acabou' })));
});

test('mudar pedido: nota que não está aberta, pedido cancelado ou de outra nota mostra a saída', async () => {
  const [enviado] = nota.pedidos;
  for (const dados of [{ status: 'confirmada' as const }, { status: 'cancelada' as const }, { pedidos: [{ ...enviado, status: 'cancelado' as const }] }, { pedidos: [{ ...enviado, id: 'p9' }] }]) {
    nota = notaCom([itemDe({})], dados);
    abrir(<MudarPedido />, '/equipe/notas/pedido/?nota=n1&id=p1');
    expect(await screen.findByText('Este pedido não pode ser mudado.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver nota' })).toHaveAttribute('href', expect.stringContaining('id=n1'));
    cleanup();
  }
});

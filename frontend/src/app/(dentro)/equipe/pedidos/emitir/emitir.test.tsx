// @vitest-environment jsdom
// Emitir a nota, dentro da moldura e com uma API falsa que recusa como o servidor.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { FaltaDoProduto, ItemDoPedido, NotaDoAdmin, OutraNota } from '@/types/api';
import PedidosPendentes from '../PedidosPendentes';
import EmitirNota from './EmitirNota';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const [DIA, NOVO] = ['2026-12-30', '2026-12-31'];
const EM = '2026-12-29T13:00:00.000Z';
const item = (dados: Partial<ItemDoPedido> = {}): ItemDoPedido => ({
  id: 'i1', produtoUnidadeId: 'cx', nome: 'Tomate', unidade: 'Caixa', conteudo: null, aceitaFracao: false, quantidadePedida: 8, quantidade: 8, precoCentavos: 7500, subtotalCentavos: 60000,
  situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false, mudancas: [], ...dados,
});
const pedido = (itens: ItemDoPedido[], dados = {}): NotaDoAdmin['pedidos'][number] => ({ id: 'p1', criadoEm: EM, criadoPor: 'Ana', versao: 1, status: 'enviado', observacao: null, itens, ...dados });
const CRIADA: NotaDoAdmin['historico'][number] = { antes: null, depois: 'aberta', pedidoId: null, motivo: null, automatico: false, por: 'Ana', em: EM, dataAntes: null, dataDepois: null };
const NOTA: NotaDoAdmin = {
  id: 'n1', numero: 152, cliente: 'Mercado do João', endereco: 'Rua 1', dataEntrega: DIA, status: 'aberta', totalCentavos: 85000, pendencias: 0, saldoCentavos: 85000, situacaoPagamento: 'pendente', pagamentos: [], marca: 'm1', motivoCancelamento: null, entregueEm: null, fotos: [], pagoCentavos: 0, semItens: false, historico: [CRIADA],
  pedidos: [
    pedido([item(), item({ id: 'i2', nome: 'Couve', unidade: 'Molho', conteudo: '10 pés', quantidade: 5, subtotalCentavos: 25000 }), item({ id: 'i3', nome: 'Uva', quantidade: 0, subtotalCentavos: 0 }), item({ id: 'i4', nome: 'caqui', situacao: 'recusado' })]),
    pedido([item({ id: 'i5', nome: 'Alface' })], { id: 'p2', status: 'cancelado' }),
  ],
};
const N155: OutraNota = { id: 'n5', numero: 155, status: 'confirmada', totalCentavos: 32000 };
const N160: OutraNota = { id: 'n6', numero: 160, status: 'aberta', totalCentavos: 1000 };

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, status);
type Emissao = { marca: string; dataEntrega: string; outrasVistas: string[] };
let nota: NotaDoAdmin;
let doDia: Record<string, OutraNota[]>;
let api: Record<string, (corpo: Emissao, consulta: URLSearchParams) => Response | Promise<Response>>;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-29T17:00:00Z'), toFake: ['Date'] });
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  [nota, doDia] = [NOTA, {}];
  api = {
    'GET /api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }), 'GET /api/notas/n1': () => ok({ nota }),
    'GET /api/estoque/notas/n1': () => ok({ ligado: false, faltas: [] }),
    'GET /api/notas/n1/outras': (_corpo, consulta) => ok({ notas: doDia[consulta.get('data')!] ?? [] }),
    'GET /api/painel/pedidos': () => ok({ hoje: '2026-12-29', amanha: DIA, avisos: { aguardando: 0, semPreco: 0, atrasados: 0 }, clientes: [] }),
    'POST /api/notas/n1/confirmar': ({ marca, dataEntrega, outrasVistas }) => {
      if (marca !== nota.marca) return recusa(409, 'NOTA_MUDOU', 'Esta nota mudou depois que você abriu. Veja como ficou antes de continuar.');
      if (dataEntrega !== nota.dataEntrega) {
        if (dataEntrega < '2026-12-29' || dataEntrega > '2027-01-12') return recusa(400, 'DATA_INVALIDA', 'Escolha uma data de 29/12 a 12/01.', 'dataEntrega');
        if ((doDia[dataEntrega] ?? []).some(({ id }) => !outrasVistas.includes(id))) {
          return recusa(409, 'OUTRA_NOTA_NO_DIA', 'Este cliente já tem outra nota para 31/12 neste endereço. Veja antes de emitir.', 'dataEntrega');
        }
      }
      return ok({ nota: (nota = { ...nota, status: 'confirmada', dataEntrega }) });
    },
  };
  vi.stubGlobal('fetch', vi.fn(async (endereco: string, { method, body, signal }: RequestInit) => {
    const url = new URL(endereco, 'http://localhost');
    // Como o de verdade: desistir de esperar também é falha.
    const desistiu = new Promise<never>((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))));
    return Promise.race([api[`${method} ${url.pathname}`](body ? JSON.parse(body as string) : undefined, url.searchParams), desistiu]);
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ENDERECO = '/equipe/pedidos/emitir/?id=n1';
function abrir(endereco = ENDERECO) {
  window.history.replaceState(null, '', endereco);
  const { rerender } = render(<Area><EmitirNota /></Area>, { wrapper: QueryProvider });
  return (outro: React.ReactNode, novo: string) => {
    window.history.replaceState(null, '', novo);
    rerender(<Area>{outro}</Area>);
  };
}
// O roteador simulado não troca a tela: o aviso aparece ao chegar a Pedidos.
const chegarAPedidos = async (irPara: ReturnType<typeof abrir>, aviso: string) => {
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedidos/'));
  irPara(<PedidosPendentes />, '/equipe/pedidos/');
  expect(await screen.findByText(aviso)).toBeInTheDocument();
};
const campo = () => screen.getByLabelText('Data da entrega');
const abrirFormulario = async () => {
  const irPara = abrir();
  await screen.findByLabelText('Data da entrega');
  return irPara;
};
const mudar = (value: string) => fireEvent.change(campo(), { target: { value } });
const botao = (name: string) => screen.getByRole('button', { name });
const tocar = (name: string) => fireEvent.click(botao(name));
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const enviados = () => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'POST').map(([, opcoes]) => JSON.parse(opcoes!.body as string));
const buscas = () => vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/outras'));

test('a data do pedido já vem, com os itens que valem, o total e os avisos; sem mudar, emite direto e volta a Pedidos', async () => {
  const irPara = await abrirFormulario();
  expect(campo()).toHaveValue(DIA);
  expect(campo()).toHaveAccessibleDescription('O cliente pediu para quarta, 30/12.');
  expect(texto()).toMatch(/^Mercado do João, nota 0152Rua 1Data da entrega/);
  expect(texto()).toMatch(/8 Caixa Tomate R\$ 600,005 Molho \(10 pés\) Couve R\$ 250,00Total R\$ 850,00Depois de emitir, o cliente não muda mais o pedido\.Controle interno, sem valor fiscal$/);
  expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/pedidos\/?$/));
  tocar('Emitir nota');
  tocar('Emitir nota');
  await chegarAPedidos(irPara, 'Nota 0152 emitida para quarta, 30/12.');
  expect(enviados()).toEqual([{ marca: 'm1', dataEntrega: DIA, outrasVistas: [] }]);
  expect(buscas()).toEqual([]);
});

test('data nova sem outra nota: diz que o cliente vai ver, e emite sem perguntar', async () => {
  const irPara = await abrirFormulario();
  mudar(NOVO);
  expect(campo()).toHaveAccessibleDescription('O cliente pediu para quarta, 30/12. O cliente vai ver a data nova.');
  await waitFor(() => expect(buscas()).toEqual([`/api/notas/n1/outras?data=${NOVO}`]));
  tocar('Emitir nota');
  await chegarAPedidos(irPara, 'Nota 0152 emitida para quinta, 31/12.');
  expect(enviados()).toEqual([{ marca: 'm1', dataEntrega: NOVO, outrasVistas: [] }]);
});

test('com outra no dia: mostra, pergunta, "Não" não emite, e "Sim" manda as vistas', async () => {
  doDia[NOVO] = [N155];
  await abrirFormulario();
  const aviso = within(screen.getByRole('main')).getByRole('status');
  expect(aviso).toBeEmptyDOMElement();
  mudar(NOVO);
  await waitFor(() => expect(aviso).toHaveTextContent('Este cliente já tem nota para quinta, 31/12, neste endereço:'));
  expect(texto()).toContain('Nota 0155EmitidaR$ 320,00Ver nota 0155');
  tocar('Emitir nota');
  expect(screen.getByRole('dialog', { name: 'Ficar com 2 notas para o mesmo dia?' })).toHaveAccessibleDescription('A nota 0155 continua separada.');
  tocar('Não');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(enviados()).toEqual([]);
  tocar('Emitir nota');
  tocar('Sim, emitir');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedidos/'));
  expect(enviados()).toEqual([{ marca: 'm1', dataEntrega: NOVO, outrasVistas: ['n5'] }]);
});

test('a que surge com a pergunta aberta não é confirmada sem ser vista: a pergunta fecha, ela aparece, e a próxima pergunta tem as duas', async () => {
  doDia[NOVO] = [N155];
  await abrirFormulario();
  mudar(NOVO);
  await screen.findByText('Nota 0155');
  tocar('Emitir nota');
  doDia[NOVO] = [N155, N160];
  // A pessoa sai do app e volta: a lista é buscada de novo por trás da pergunta.
  fireEvent(window, new Event('visibilitychange'));
  await screen.findByText('Nota 0160');
  expect(screen.getByRole('dialog', { name: 'Ficar com 2 notas para o mesmo dia?' })).toHaveAccessibleDescription('A nota 0155 continua separada.');
  tocar('Sim, emitir');
  expect(await screen.findByRole('alert')).toHaveTextContent('Este cliente já tem outra nota para 31/12 neste endereço. Veja antes de emitir.');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(texto()).toContain('Este cliente já tem 2 notas para quinta, 31/12, neste endereço:');
  await waitFor(() => expect(botao('Emitir nota')).toBeEnabled());
  tocar('Emitir nota');
  expect(screen.getByRole('dialog', { name: 'Ficar com 3 notas para o mesmo dia?' })).toHaveAccessibleDescription('As notas 0155 e 0160 continuam separadas.');
  tocar('Sim, emitir');
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(enviados().map(({ outrasVistas }) => outrasVistas)).toEqual([['n5'], ['n5', 'n6']]);
});

test('tocou antes de a busca chegar: o servidor recusa, a outra aparece, e a próxima vez pergunta', async () => {
  doDia[NOVO] = [N155];
  const certa = api['GET /api/notas/n1/outras'];
  let segurar = true;
  let soltar = () => {};
  api['GET /api/notas/n1/outras'] = (corpo, consulta) => (segurar ? new Promise((resolve) => (soltar = () => resolve(certa(corpo, consulta)))) : certa(corpo, consulta));
  await abrirFormulario();
  mudar(NOVO);
  await waitFor(() => expect(buscas()).toHaveLength(1));
  tocar('Emitir nota');
  await waitFor(() => expect(enviados()).toHaveLength(1));
  segurar = false;
  soltar();
  expect(await screen.findByRole('alert')).toHaveTextContent(/^Este cliente já tem outra nota/);
  expect(await screen.findByText('Nota 0155')).toBeInTheDocument();
  await waitFor(() => expect(botao('Emitir nota')).toBeEnabled());
  tocar('Emitir nota');
  expect(screen.getByRole('dialog', { name: 'Ficar com 2 notas para o mesmo dia?' })).toBeInTheDocument();
  expect(enviados()).toHaveLength(1);
});

test('data vazia não vai; recusada, o erro fica no campo com o foco, e some ao mudar', async () => {
  await abrirFormulario();
  mudar('');
  tocar('Emitir nota');
  expect(campo()).toHaveAccessibleDescription(/Escolha a data da entrega\./);
  expect(campo()).toHaveFocus();
  expect(enviados()).toEqual([]);
  mudar('2026-12-20');
  expect(campo()).not.toHaveAccessibleDescription(/Escolha a data/);
  tocar('Emitir nota');
  await waitFor(() => expect(campo()).toHaveAccessibleDescription(/Escolha uma data de 29\/12 a 12\/01\./));
  await waitFor(() => expect(campo()).toHaveFocus());
  mudar(DIA);
  expect(campo()).toHaveAccessibleDescription('O cliente pediu para quarta, 30/12.');
});

test('dia que já passou avisa e emite; data já mudada antes não é a que o cliente pediu', async () => {
  nota = { ...NOTA, dataEntrega: '2026-12-28' };
  const irPara = await abrirFormulario();
  expect(campo()).toHaveAccessibleDescription('O cliente pediu para segunda, 28/12. Este dia já passou. Confira a data.');
  tocar('Emitir nota');
  await chegarAPedidos(irPara, 'Nota 0152 emitida para segunda, 28/12.');
  cleanup();
  nota = { ...NOTA, historico: [CRIADA, { ...CRIADA, antes: 'aberta', depois: 'confirmada', dataAntes: '2026-12-29', dataDepois: DIA }] };
  await abrirFormulario();
  expect(campo()).toHaveAccessibleDescription('A entrega está marcada para quarta, 30/12.');
});

test('a nota mudou: recusa, "Ver como ficou" traz a nova e emite com ela', async () => {
  await abrirFormulario();
  nota = { ...NOTA, marca: 'm2', totalCentavos: 99900 };
  tocar('Emitir nota');
  expect(await screen.findByRole('alert')).toHaveTextContent(/^Esta nota mudou depois que você abriu/);
  expect(texto()).toContain('Total R$ 850,00');
  await waitFor(() => expect(botao('Ver como ficou')).toBeEnabled());
  tocar('Ver como ficou');
  await waitFor(() => expect(texto()).toContain('Total R$ 999,00'));
  tocar('Emitir nota');
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(enviados().map(({ marca }) => marca)).toEqual(['m1', 'm2']);
});

test('ver a outra nota e voltar mantém a data; recomeçando por Pedidos, vem a do pedido', async () => {
  doDia[NOVO] = [N155];
  const irPara = await abrirFormulario();
  mudar(NOVO);
  window.addEventListener('click', (event) => event.preventDefault(), { once: true });
  fireEvent.click(await screen.findByRole('link', { name: 'Ver nota 0155' }));
  irPara(<p>nota</p>, '/equipe/notas/ver/?id=n5');
  await waitFor(() => expect(screen.getByRole('link', { name: 'Voltar' }).getAttribute('href')).toMatch(/\/equipe\/pedidos\/emitir\/?\?id=n1$/));
  irPara(<EmitirNota />, ENDERECO);
  await waitFor(() => expect(campo()).toHaveValue(NOVO));
  expect(await screen.findByText('Nota 0155')).toBeInTheDocument();
  irPara(<PedidosPendentes />, '/equipe/pedidos/');
  await screen.findByText(/^Nenhum pedido pendente/);
  irPara(<EmitirNota />, ENDERECO);
  await waitFor(() => expect(campo()).toHaveValue(DIA));
});

test('nota que não pode ser emitida diz por quê; a que não existe tem saída', async () => {
  for (const [dados, motivo] of [
    [{ status: 'confirmada' }, 'Esta nota já foi emitida.'], [{ status: 'cancelada' }, 'Esta nota não pode ser emitida.'], [{ pendencias: 2 }, 'Para emitir, falta resolver ou pôr preço em 2 itens.'], [{ semItens: true }, 'Nenhum item para entregar.'],
  ] as [Partial<NotaDoAdmin>, string][]) {
    nota = { ...NOTA, ...dados };
    abrir();
    expect(await screen.findByText(motivo)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver nota' })).toHaveAttribute('href', expect.stringContaining('id=n1'));
    expect(screen.queryByRole('button', { name: 'Emitir nota' })).toBeNull();
    cleanup();
  }
  api['GET /api/notas/n1'] = () => recusa(404, 'NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
  for (const endereco of [ENDERECO, '/equipe/pedidos/emitir/']) {
    abrir(endereco);
    expect(await screen.findByText('Nota não encontrada.')).toBeInTheDocument();
    cleanup();
  }
});

const FALTA: FaltaDoProduto = { chave: 'cx', nome: 'Tomate', unidade: 'Caixa', conteudo: null, nestaNota: 8, galpao: 10, jaEmitido: 8, falta: 6, aChegar: 10, contado: true };
test('o que falta no galpão aparece entre os itens e o total, junto com a nota, e ela é emitida do mesmo jeito', async () => {
  let soltar = () => {};
  api['GET /api/estoque/notas/n1'] = () => new Promise((resolve) => (soltar = () => resolve(ok({ ligado: true, faltas: [FALTA, { ...FALTA, chave: 'mo', nome: 'Couve', unidade: 'Molho', falta: 1, contado: false }] }))));
  abrir();
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toContain('/api/estoque/notas/n1'));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByLabelText('Data da entrega')).toBeNull();
  soltar();
  await screen.findByLabelText('Data da entrega');
  expect(texto()).toMatch(
    /Couve R\$ 250,00Falta no galpãoTomate, Caixa: faltam 6Nesta nota 8, no galpão 10, já emitido para outros 8\.A chegar: 10Couve, Molho: falta 1.*Este produto ainda não foi contado\.Dá para emitir assim mesmo\.Total R\$ 850,00/
  );
  tocar('Emitir nota');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedidos/'));
  expect(enviados()).toHaveLength(1);
});

test('nada falta: nenhum aviso; com erro ou sem resposta em 5 segundos, abre sem ele e emite', async () => {
  api['GET /api/estoque/notas/n1'] = () => ok({ ligado: true, faltas: [] });
  await abrirFormulario();
  expect(texto()).not.toMatch(/galpão|estoque/);
  cleanup();
  api['GET /api/estoque/notas/n1'] = () => recusa(500, 'ERRO_INTERNO', 'x');
  await abrirFormulario();
  expect(texto()).toContain('Não deu para conferir o estoque.Total');
  cleanup();
  api['GET /api/estoque/notas/n1'] = () => new Promise(() => {});
  const abriuEm = performance.now();
  abrir();
  await screen.findByLabelText('Data da entrega', undefined, { timeout: 7000 });
  expect(performance.now() - abriuEm).toBeGreaterThan(4500);
  expect(texto()).toContain('Não deu para conferir o estoque.Total');
  tocar('Emitir nota');
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/pedidos/'));
}, 15_000);

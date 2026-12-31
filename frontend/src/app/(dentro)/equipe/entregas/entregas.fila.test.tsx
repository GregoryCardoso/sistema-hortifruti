// @vitest-environment jsdom
// Entregar pela fila do aparelho: sem internet, pela cópia, com a nota que mudou e com cada recusa. Uma API falsa guarda o que recebe.
import 'fake-indexeddb/auto';
import { locks } from 'node:worker_threads';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import type { Envio } from '@/lib/fila';
import { reduzirFoto } from '@/lib/foto';
import type { Entregas, ItemDoPedido, NotaDaEntrega } from '@/types/api';
import Envios from '../envios/Envios';
import ListaDeEntregas from './ListaDeEntregas';
import SairParaARota from './sair/SairParaARota';
import VerEntrega from './ver/VerEntrega';

// O Blob do jsdom não passa pelo `structuredClone`, que é como o aparelho guarda. Antes dos imports: o Dexie anota o que existe ao carregar.
vi.hoisted(() => {
  globalThis.Blob = process.getBuiltinModule('node:buffer').Blob as typeof Blob;
});
vi.mock('@/lib/foto', async (original) => ({ ...(await original<object>()), reduzirFoto: vi.fn() }));
const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));
configure({ asyncUtilTimeout: 3000 });
// O jsdom não tem.
Object.defineProperty(navigator, 'locks', { value: locks });

const RUI = { id: 'rui', nome: 'Rui', papel: 'funcionario' };
const HOJE = hojeEmSaoPaulo();
const item = (quantidade: number): ItemDoPedido => ({
  id: 'i', produtoUnidadeId: 'pu', nome: 'Tomate', unidade: 'Caixa', conteudo: null, aceitaFracao: false, quantidadePedida: 4, quantidade, precoCentavos: 7500, subtotalCentavos: quantidade * 7500, situacao: 'ok',
  nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false, mudancas: [],
});
const inteira = (id: string, dados: Partial<NotaDaEntrega> = {}, quantidade = 4): NotaDaEntrega => ({
  id, numero: 152, cliente: `Loja ${id}`, endereco: 'Rua 1', dataEntrega: HOJE, status: 'em_rota', totalCentavos: quantidade * 7500, pendencias: 0, saldoCentavos: 0, situacaoPagamento: 'pendente', motivoCancelamento: null, entregueEm: null,
  fotos: [], pagoCentavos: 0, semItens: false, referencia: 'Portão azul', marca: 'm', pedidos: [{ id: 'p', criadoEm: `${HOJE}T10:00:00.000Z`, status: 'enviado', observacao: null, itens: [item(quantidade)] }], ...dados,
});
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string) => resposta({ success: false, error: { code, message } }, status);

type Recebido = { notaId: string; id: string; marca: string; haSegundos: number; foto: string };
let notas: NotaDaEntrega[];
let entregues: Map<string, Recebido>;
let semRede: boolean;
let antes: (chamada: string) => Response | 'perder' | void;
const enviados: Recebido[] = [];
const chamadas: string[] = [];
function listas(): Entregas {
  const com = (status: string) => notas.filter((nota) => nota.status === status);
  return { hoje: HOJE, amanha: somarDias(HOJE, 1), emRota: com('em_rota'), paraSair: com('confirmada'), entreguesHoje: com('entregue'), notas: [...com('em_rota'), ...com('confirmada')] };
}
async function servidor(metodo: string, url: URL, corpo: unknown): Promise<Response> {
  const caminho = url.pathname.replace('/api', '');
  if (caminho === '/sessao') return ok({ usuario: RUI });
  if (caminho === '/entregas') return ok(listas());
  const [, , notaId, , id] = caminho.split('/');
  const nota = notas.find((uma) => uma.id === notaId);
  if (metodo === 'GET') return nota ? ok({ nota }) : recusa(404, 'NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
  const recebido = { notaId, id, marca: url.searchParams.get('marca')!, haSegundos: Number(url.searchParams.get('haSegundos')), foto: await (corpo as Blob).text() };
  enviados.push(recebido);
  const repetido = entregues.has(id);
  if (!repetido) {
    if (nota!.status === 'entregue') return recusa(409, 'JA_ENTREGUE', 'Esta nota já foi entregue.');
    if (nota!.marca !== recebido.marca) return recusa(409, 'NOTA_MUDOU', 'Esta nota mudou depois que você abriu. Confira os itens antes de entregar.');
    entregues.set(id, recebido);
    Object.assign(nota!, { status: 'entregue', entregueEm: new Date(Date.now() - recebido.haSegundos * 1000).toISOString() });
  }
  return ok({ entrega: { notaId, numero: 152, cliente: '', entregueEm: nota!.entregueEm }, repetido });
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  URL.createObjectURL = vi.fn(() => 'blob:foto');
  URL.revokeObjectURL = vi.fn();
  vi.mocked(reduzirFoto).mockImplementation(async () => new Blob(['a foto'], { type: 'image/jpeg' }));
  [notas, entregues, semRede, antes] = [[inteira('a'), inteira('b', { status: 'confirmada', numero: 160 })], new Map(), false, () => {}];
  enviados.length = chamadas.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (caminho: string, { method = 'GET', body }: RequestInit) => {
    if (semRede) throw new TypeError('Failed to fetch');
    const url = new URL(caminho, 'http://x');
    chamadas.push(`${method} ${url.pathname}`);
    const pronta = antes(`${method} ${url.pathname}`);
    if (pronta instanceof Response) return pronta;
    const res = await servidor(method, url, body);
    if (pronta === 'perder') throw new TypeError('Failed to fetch');
    return res;
  }));
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  await Dexie.delete('fila');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const TELAS = { lista: ['/equipe/entregas/', ListaDeEntregas], ver: ['/equipe/entregas/ver/', VerEntrega], sair: ['/equipe/entregas/sair/', SairParaARota], envios: ['/equipe/envios/', Envios] } as const;
type Qual = keyof typeof TELAS;
// Abre o app do zero. Devolve como trocar de tela sem perder a memória.
function abrir(tela: Qual, busca = '') {
  cleanup();
  const ir = (qual: Qual, com = '') => {
    const [caminho, Tela] = TELAS[qual];
    window.history.replaceState(null, '', caminho + com);
    return <Area><Tela key={qual + com} /></Area>;
  };
  const { rerender } = render(ir(tela, busca), { wrapper: QueryProvider });
  return (qual: Qual, com = '') => rerender(ir(qual, com));
}
async function naFila(): Promise<Envio[]> {
  const db = await new Dexie('fila').open();
  try {
    return await db.table('envios').toArray();
  } finally {
    db.close();
  }
}
const vazia = () => waitFor(async () => expect(await naFila()).toEqual([]));
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const secoes = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const guardarCopia = (dados: object = {}, valor: unknown = listas()) => {
  localStorage.setItem('quem-entrou', JSON.stringify({ usuario: RUI, em: Date.now() }));
  localStorage.setItem('entregas', JSON.stringify({ usuarioId: 'rui', em: Date.now(), valor, ...dados }));
};
async function entregar() {
  await waitFor(() => expect(screen.getByRole('button', { name: /irar foto/ })).not.toHaveAttribute('aria-busy'));
  fireEvent.change(screen.getByLabelText('Foto da entrega', { selector: 'input' }), { target: { files: [new File(['x'], 'x.jpg')] } });
  const botao = await screen.findByRole('button', { name: 'Entregar' });
  router.replace.mockClear();
  // Toque duplo.
  fireEvent.click(botao);
  fireEvent.click(botao);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/entregas/'));
}
const voltarARede = async () => {
  semRede = false;
  await act(async () => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
};

test('aberto do zero sem internet: abre a nota pela cópia, entrega, e a foto vai sozinha depois, uma vez, com a hora dela', async () => {
  guardarCopia();
  semRede = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  const ir = abrir('lista');
  expect(await screen.findByText(/^Sem internet\. Lista vista em \d\d\/\d\d, \d\d:\d\d\. Pode ter mudado\.$/)).toBeInTheDocument();
  expect(secoes()).toEqual(['Em rota (1)', 'Para sair (1)']);
  ir('ver', '?id=a');
  expect(await screen.findByText(/^Sem internet\. Nota vista em/)).toBeInTheDocument();
  expect(texto()).toContain('Portão azul');
  expect(texto()).toContain('Caixa: 4 × R$ 75,00');
  await entregar();
  const [guardado] = await naFila();
  expect(guardado).toMatchObject({ tipo: 'entrega', texto: 'Entrega da nota 0152, Loja a', situacao: 'aguardando' });
  ir('lista');
  expect(await screen.findByText('Entrega da nota 0152 guardada.')).toBeInTheDocument();
  await waitFor(() => expect(secoes()).toEqual(['Para sair (1)', 'Aguardando envio (1)']));

  // Fecha e abre pela seção: sem outra foto.
  const outra = abrir('lista');
  const espera = within(await screen.findByRole('region', { name: 'Aguardando envio (1)' }));
  expect(espera.getByRole('link')).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/entregas\/ver\/?\?id=a$/));
  outra('ver', '?id=a');
  expect(await screen.findByText('Entrega guardada. Falta enviar.')).toBeInTheDocument();
  expect(await screen.findByAltText('Foto que você tirou')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /ntregar|foto/ })).toBeNull();
  // A emitida também entrega direto, e a saída exige internet.
  outra('ver', '?id=b');
  fireEvent.click(await screen.findByRole('button', { name: 'Sair para a rota' }));
  expect(await screen.findByText('Para marcar a saída, é preciso internet.')).toBeInTheDocument();

  outra('lista');
  await screen.findByText(/^Sem internet\. Lista vista em/);
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  vi.setSystemTime(Date.now() + 7_200_000);
  await voltarARede();
  await vazia();
  expect(enviados).toEqual([{ notaId: 'a', id: guardado.id, marca: 'm', haSegundos: expect.any(Number), foto: 'a foto' }]);
  expect(Math.abs(enviados[0].haSegundos - 7200)).toBeLessThan(30);
  await waitFor(() => expect(secoes()).toEqual(['Para sair (1)', 'Entregues hoje (1)']));
  expect(JSON.parse(localStorage.getItem('entregas')!).valor.entreguesHoje).toHaveLength(1);
  expect(JSON.stringify(localStorage)).not.toContain('a foto');
});

test('resposta perdida: uma entrega só; e o formulário de saída aberto não se move quando a fila termina', async () => {
  antes = (chamada) => (chamada.startsWith('PUT') ? 'perder' : undefined);
  const ir = abrir('ver', '?id=a');
  await screen.findByText('Portão azul');
  await entregar();
  await waitFor(() => expect(entregues.size).toBe(1));
  expect((await naFila()).map(({ situacao }) => situacao)).toEqual(['aguardando']);
  ir('sair');
  await screen.findByRole('checkbox', { name: 'Loja b' });
  notas.push(inteira('c', { status: 'confirmada' }));
  antes = () => {};
  await voltarARede();
  await vazia();
  expect([entregues.size, new Set(enviados.map(({ id }) => id)).size]).toEqual([1, 1]);
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
});

test('a nota mudou: "Conferir a nota" mostra a de agora com a mesma foto, e entregar mantém o id e a hora', async () => {
  guardarCopia();
  semRede = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  let ir = abrir('ver', '?id=a');
  await screen.findByText('Portão azul');
  await entregar();
  notas[0] = inteira('a', { marca: 'nova' }, 3);
  vi.setSystemTime(Date.now() + 3_600_000);
  semRede = false;
  ir = abrir('envios');
  const link = await screen.findByRole('link', { name: 'Conferir a nota: Entrega da nota 0152, Loja a' });
  expect(texto()).toContain('Esta nota mudou depois que você abriu.');
  expect(texto()).not.toContain('avise o dono');
  // Tentar de novo com a marca antiga é seguro.
  const vezes = enviados.length;
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await waitFor(() => expect(enviados.length).toBeGreaterThan(vezes));
  await screen.findByRole('link', { name: /^Conferir a nota/ });
  expect(entregues.size).toBe(0);
  expect(link.getAttribute('href')).toMatch(/\?id=a$/);

  // Sem internet, a nota da cópia não serve para conferir.
  semRede = true;
  ir = abrir('ver', '?id=a');
  expect(await screen.findByText('Para conferir a nota, é preciso internet.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Entregar' })).toBeNull();
  semRede = false;
  ir('lista');
  ir = abrir('ver', '?id=a');
  await screen.findByText('Confira se foi isto que você deixou. Se foi diferente, avise o dono.');
  await waitFor(() => expect(texto()).toContain('Caixa: 3 × R$ 75,00'));
  expect(screen.getByAltText('Foto que você tirou')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /foto/ })).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Entregar' })).not.toHaveAttribute('aria-busy'));
  fireEvent.click(screen.getByRole('button', { name: 'Entregar' }));
  await waitFor(() => expect(router.replace).toHaveBeenLastCalledWith('/equipe/entregas/'));
  await vazia();
  expect(new Set(enviados.map(({ id }) => id)).size).toBe(1);
  const [gravada] = entregues.values();
  expect([gravada.marca, gravada.foto]).toEqual(['nova', 'a foto']);
  expect(Math.abs(gravada.haSegundos - 3600)).toBeLessThan(30);
});

const AVISE = 'Se você deixou a mercadoria, avise o dono.';
test.each([
  ['JA_ENTREGUE', 'Esta nota já foi entregue.', false],
  ['STATUS_NAO_PERMITE', 'Esta nota está cancelada e não pode ser entregue.', true],
  ['NOTA_NAO_ENCONTRADA', 'Nota não encontrada.', true],
  ['FOTO_INVALIDA', 'A foto não pôde ser aberta.', true],
])('recusada com %s: o motivo, a foto guardada e "Tirar da lista"', async (code, message, avisar) => {
  antes = (chamada) => (chamada.startsWith('PUT') ? recusa(409, code, message) : undefined);
  const ir = abrir('ver', '?id=a');
  await screen.findByText('Portão azul');
  await entregar();
  ir('envios');
  const recusados = within(await screen.findByRole('region', { name: 'Não foram aceitos (1)' }));
  expect(recusados.getByText(message)).toBeInTheDocument();
  expect(recusados.queryByText(AVISE) !== null).toBe(avisar);
  expect(recusados.queryByRole('link')).toBeNull();
  expect(recusados.queryByRole('button', { name: /^Desfazer/ })).toBeNull();
  const [{ corpo }] = await naFila();
  expect(await (corpo as { foto: Blob }).foto.text()).toBe('a foto');
  fireEvent.click(recusados.getByRole('button', { name: /^Tirar da lista/ }));
  expect(screen.getByRole('dialog')).toHaveTextContent('A entrega não foi gravada, e a foto será apagada deste aparelho.');
});

test('sem cópia que sirva, diz o que fazer: nenhuma, de outra pessoa, vencida ou estragada', async () => {
  semRede = true;
  const AVISO = 'Sem internet. Abra Entregas uma vez com internet para poder entregar sem ela.';
  const boa = listas();
  const comNota = (dados: object) => ({ ...boa, notas: [{ ...boa.notas[0], ...dados }] });
  const casos: [object, unknown?][] = [
    [{ usuarioId: 'ana' }], [{ em: Date.now() - 31 * 86_400_000 }], [{}, null], [{}, { ...boa, notas: undefined }], [{}, comNota({ dataEntrega: 'amanhã' })], [{}, comNota({ pedidos: [{ id: 'p' }] })], [{}, comNota({ marca: 5 })],
  ];
  for (const [dados, valor = boa] of casos) {
    guardarCopia(dados, valor);
    for (const [tela, busca] of [['lista', ''], ['ver', '?id=a']] as const) {
      abrir(tela, busca);
      expect(await screen.findByText(AVISO)).toBeInTheDocument();
    }
  }
  abrir('sair');
  expect(await screen.findByText('Para marcar a saída, é preciso internet.')).toBeInTheDocument();
});

test('cópia de ontem: o que era hoje vira atrasado, e as entregues de ontem somem', async () => {
  const ontem = somarDias(HOJE, -1);
  notas = [inteira('b', { status: 'confirmada', dataEntrega: ontem }), inteira('e', { status: 'entregue' })];
  guardarCopia({}, { ...listas(), hoje: ontem, amanha: HOJE });
  semRede = true;
  abrir('lista');
  await screen.findByRole('heading', { name: 'Atrasadas' });
  expect(secoes()).toEqual(['Para sair (1)']);
});

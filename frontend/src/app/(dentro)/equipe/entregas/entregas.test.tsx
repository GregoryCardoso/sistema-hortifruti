// @vitest-environment jsdom
// Entregas, Sair para a rota e a entrega aberta, dentro da moldura e com uma API falsa. O jsdom não tem onde guardar a fila: aqui a foto vai
// direto. Com a fila, em entregas.fila.test.tsx.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { enderecoNoMapa } from '@/lib/entregas';
import { reduzirFoto } from '@/lib/foto';
import type { Entregas, NotaDaEntrega, NotaDaLista } from '@/types/api';
import ListaDeEntregas from './ListaDeEntregas';
import SairParaARota from './sair/SairParaARota';
import VerEntrega from './ver/VerEntrega';

vi.mock('@/lib/foto', async (original) => ({ ...(await original<object>()), reduzirFoto: vi.fn() }));
configure({ asyncUtilTimeout: 3000 });
const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const nota = (id: string, dados: Partial<NotaDaLista> = {}): NotaDaLista => ({
  id, numero: 152, cliente: `Loja ${id}`, endereco: 'Rua 1', dataEntrega: '2026-12-28', status: 'confirmada', totalCentavos: 75000, pendencias: 0, saldoCentavos: 75000, situacaoPagamento: 'pendente', ...dados,
});
const VAZIA: Entregas = { hoje: '2026-12-28', amanha: '2026-12-29', emRota: [], paraSair: [], entreguesHoje: [], notas: [] };
const PARA_SAIR = [nota('velha', { dataEntrega: '2026-12-26' }), nota('ontem', { dataEntrega: '2026-12-27' }), nota('a'), nota('b', { numero: 160 }), nota('c', { dataEntrega: '2026-12-29' }), nota('d', { dataEntrega: '2026-12-31' })];
const ABERTA: NotaDaEntrega = { ...nota('a', { endereco: 'Praça São João, 5 & fundos' }), motivoCancelamento: null, entregueEm: null, fotos: [], pagoCentavos: 0, semItens: false, pedidos: [], referencia: 'Portão azul', marca: 'm' };

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string) => resposta({ success: false, error: { code, message } }, status);
let entregas: Entregas;
let aberta: NotaDaEntrega;
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  entregas = VAZIA;
  aberta = ABERTA;
  api = {
    'GET /api/sessao': () => ok({ usuario: { id: '1', nome: 'Ana', papel: 'funcionario' } }),
    'GET /api/entregas': () => ok(entregas),
    'GET /api/entregas/a': () => ok({ nota: aberta }),
    'POST /api/entregas/sair': () => ok({ sairam: 1 }),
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
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const enviados = () => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'POST').map(([, opcoes]) => JSON.parse(opcoes!.body as string));

test('Entregas: as três seções, com as atrasadas e cada dia separados, e o botão sempre à vista', async () => {
  entregas = { ...VAZIA, emRota: [nota('r', { status: 'em_rota' })], paraSair: PARA_SAIR, entreguesHoje: [nota('e', { status: 'entregue' })] };
  abrir(<ListaDeEntregas />, '/equipe/entregas/');
  await screen.findByRole('heading', { name: 'Em rota (1)' });
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Em rota (1)', 'Para sair (6)', 'Entregues hoje (1)']);
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Atrasadas', 'Hoje, segunda, 28/12', 'Amanhã, terça, 29/12', 'quinta, 31/12']);
  expect(within(screen.getByRole('region', { name: 'Para sair (6)' })).getAllByRole('link').map((a) => a.getAttribute('href')!.split('id=')[1])).toEqual(['velha', 'ontem', 'a', 'b', 'c', 'd']);
  expect(screen.getByRole('link', { name: 'Sair para a rota' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/entregas\/sair\/?$/));
});

test('Entregas vazia explica, e o botão continua lá', async () => {
  abrir(<ListaDeEntregas />, '/equipe/entregas/');
  await waitFor(() => expect(texto()).toBe('Nenhuma nota para entregar. As notas aparecem aqui depois de emitidas.'));
  expect(screen.getByRole('link', { name: 'Sair para a rota' })).toBeInTheDocument();
});

test('sair: nada vem marcado, sem marca não envia, e "Marcar todas de hoje" não desmarca as outras', async () => {
  entregas = { ...VAZIA, paraSair: PARA_SAIR };
  abrir(<SairParaARota />, '/equipe/entregas/sair/');
  const caixas = await screen.findAllByRole('checkbox');
  expect(caixas.map((c) => (c as HTMLInputElement).checked)).toEqual(Array(6).fill(false));
  fireEvent.click(screen.getByRole('button', { name: 'Sair para a rota' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Marque ao menos uma nota.');
  expect(enviados()).toEqual([]);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Loja d' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sair com 1 nota' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Marcar todas de hoje' }));
  const sair = screen.getByRole('button', { name: 'Sair com 3 notas' });
  fireEvent.click(sair);
  fireEvent.click(sair);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/entregas/'));
  expect(enviados()).toEqual([{ notas: ['a', 'b', 'd'] }]);
});

test('sair: uma mudou no meio. Mostra o erro, busca de novo e mantém as marcas das que continuam', async () => {
  entregas = { ...VAZIA, paraSair: PARA_SAIR };
  abrir(<SairParaARota />, '/equipe/entregas/sair/');
  for (const nome of ['Loja a', 'Loja b']) fireEvent.click(await screen.findByRole('checkbox', { name: nome }));
  api['POST /api/entregas/sair'] = () => {
    entregas = { ...entregas, paraSair: PARA_SAIR.filter(({ id }) => id !== 'a') };
    return recusa(409, 'NOTA_NAO_SAI', 'A nota 0152 não está mais emitida. Nenhuma saiu. Confira a lista e tente de novo.');
  };
  fireEvent.click(screen.getByRole('button', { name: 'Sair com 2 notas' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Nenhuma saiu.');
  expect(screen.queryByRole('checkbox', { name: 'Loja a' })).not.toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Loja b' })).toBeChecked();
  api['POST /api/entregas/sair'] = () => ok({ sairam: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Sair com 1 nota' }));
  await waitFor(() => expect(enviados().at(-1)).toEqual({ notas: ['b'] }));
});

test('sair: sem resposta, as marcas ficam; sem nota nenhuma, leva a Entregas', async () => {
  entregas = { ...VAZIA, paraSair: [nota('a')] };
  api['POST /api/entregas/sair'] = () => Promise.reject(new TypeError('Failed to fetch'));
  abrir(<SairParaARota />, '/equipe/entregas/sair/');
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Loja a' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sair com 1 nota' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('checkbox', { name: 'Loja a' })).toBeChecked();
  expect(router.replace).not.toHaveBeenCalled();
  cleanup();
  entregas = VAZIA;
  abrir(<SairParaARota />, '/equipe/entregas/sair/');
  expect(await screen.findByText('Nenhuma nota emitida para sair.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ver entregas' })).toBeInTheDocument();
});

test('o mapa recebe só o endereço, com acento, vírgula e &', async () => {
  const url = new URL(enderecoNoMapa(ABERTA.endereco));
  expect([url.origin + url.pathname, Object.fromEntries(url.searchParams)]).toEqual(['https://www.google.com/maps/search/', { api: '1', query: 'Praça São João, 5 & fundos' }]);
  abrir(<VerEntrega />, '/equipe/entregas/ver/?id=a');
  const mapa = await screen.findByRole('link', { name: 'Abrir mapa' });
  expect(mapa).toHaveAttribute('href', url.href);
  expect(mapa).toHaveAttribute('target', '_blank');
  expect(mapa).toHaveAttribute('rel', 'noopener noreferrer');
  expect(mapa.getAttribute('href')).not.toMatch(/Loja|Port/);
  expect(texto()).toContain('Portão azul');
});

test('entrega: sai para a rota na própria tela, e o botão só existe na emitida', async () => {
  api['POST /api/entregas/sair'] = () => {
    aberta = { ...ABERTA, status: 'em_rota' };
    return ok({ sairam: 1 });
  };
  abrir(<VerEntrega />, '/equipe/entregas/ver/?id=a');
  fireEvent.click(await screen.findByRole('button', { name: 'Sair para a rota' }));
  expect(await screen.findByText('Nota 0152 saiu para a rota.')).toBeInTheDocument();
  expect(await screen.findByText('Em rota')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sair para a rota' })).not.toBeInTheDocument();
  expect(enviados()).toEqual([{ notas: ['a'] }]);
  for (const status of ['aberta', 'entregue', 'cancelada'] as const) {
    cleanup();
    aberta = { ...ABERTA, status };
    abrir(<VerEntrega />, '/equipe/entregas/ver/?id=a');
    await screen.findByRole('link', { name: 'Abrir mapa' });
    expect([status, screen.queryByRole('button', { name: 'Sair para a rota' })]).toEqual([status, null]);
  }
});

test('entrega: se a nota foi reaberta antes, o erro continua na tela depois que o botão some', async () => {
  api['POST /api/entregas/sair'] = () => {
    aberta = { ...ABERTA, status: 'aberta' };
    return recusa(409, 'NOTA_NAO_SAI', 'A nota 0152 não está mais emitida.');
  };
  abrir(<VerEntrega />, '/equipe/entregas/ver/?id=a');
  fireEvent.click(await screen.findByRole('button', { name: 'Sair para a rota' }));
  expect(await screen.findByText('Aberta')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('A nota 0152 não está mais emitida.');
  expect(screen.queryByRole('button', { name: 'Sair para a rota' })).not.toBeInTheDocument();
});

test('entrega que não existe ou saiu do alcance leva a Entregas', async () => {
  api['GET /api/entregas/a'] = () => recusa(404, 'NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
  for (const endereco of ['?id=a', '']) {
    cleanup();
    abrir(<VerEntrega />, `/equipe/entregas/ver/${endereco}`);
    expect(await screen.findByText('Nota não encontrada.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver entregas' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/entregas\/?$/));
  }
});

describe('entrega com foto', () => {
  const FOTO = new Blob(['x'], { type: 'image/jpeg' });
  const envios = () => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'PUT').map(([url, opcoes]) => ({ url: new URL(url as string, 'http://x'), corpo: opcoes!.body }));
  let respostas: (() => Response)[];
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:foto');
    URL.revokeObjectURL = vi.fn();
    vi.mocked(reduzirFoto).mockResolvedValue(FOTO);
    aberta = { ...ABERTA, status: 'em_rota' };
    respostas = [];
    const comum = fetch;
    vi.stubGlobal('fetch', vi.fn((url: string, opcoes: RequestInit) => (opcoes.method === 'PUT' ? Promise.resolve().then(() => respostas.shift()!()) : comum(url, opcoes))));
  });
  const semRede = () => {
    throw new TypeError('sem rede');
  };
  const entregou = () => ok({ entrega: { notaId: 'a', numero: 152, cliente: 'Loja a', entregueEm: '2026-12-28T13:40:00.000Z' }, repetido: false });
  async function fotografar() {
    abrir(<VerEntrega />, '/equipe/entregas/ver/?id=a');
    await screen.findByRole('link', { name: 'Abrir mapa' });
    fireEvent.change(screen.getByLabelText('Foto da entrega', { selector: 'input' }), { target: { files: [new File(['x'], 'x.jpg')] } });
    const entregar = await screen.findByRole('button', { name: 'Entregar' });
    // Espera um segundo pela fila, que este aparelho não abre.
    await waitFor(() => expect(entregar).not.toHaveAttribute('aria-busy'));
    return entregar;
  }

  test('sem resposta, a foto fica e o reenvio leva o mesmo id; ao entregar, volta para Entregas', async () => {
    respostas = [semRede, entregou];
    fireEvent.click(await fotografar());
    expect(await screen.findByRole('alert')).toHaveTextContent('Sua foto continua aqui.');
    expect(screen.getByAltText('Foto que você tirou')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Entregar' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/equipe\/entregas\/?$/)));
    const [um, dois] = envios();
    expect([um.url.pathname, um.corpo, um.url.searchParams.get('pessoaId'), um.url.searchParams.get('marca')]).toEqual([dois.url.pathname, FOTO, '1', 'm']);
  });

  test('a nota mudou: mostra o aviso, mantém a foto, e a próxima tentativa vai com a marca nova', async () => {
    respostas = [
      () => {
        aberta = { ...aberta, marca: 'nova', totalCentavos: 100 };
        return recusa(409, 'NOTA_MUDOU', 'Esta nota mudou depois que você abriu.');
      },
      entregou,
    ];
    fireEvent.click(await fotografar());
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta nota mudou');
    await waitFor(() => expect(texto()).toContain('R$ 1,00'));
    fireEvent.click(screen.getByRole('button', { name: 'Entregar' }));
    await waitFor(() => expect(envios().map(({ url }) => url.searchParams.get('marca'))).toEqual(['m', 'nova']));
  });

  test('já entregue por outra pessoa: diz o que houve e só resta ver as entregas', async () => {
    respostas = [() => recusa(409, 'JA_ENTREGUE', 'Esta nota já foi entregue.')];
    fireEvent.click(await fotografar());
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta nota já foi entregue.');
    expect(screen.getByRole('link', { name: 'Ver entregas' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ntregar|foto/ })).not.toBeInTheDocument();
  });

  test('esqueceu de marcar a saída: a foto também abre pela nota emitida', async () => {
    aberta = ABERTA;
    respostas = [entregou];
    fireEvent.click(await fotografar());
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Sair para a rota' })).not.toBeInTheDocument();
  });

  test('entregue: a hora e a foto, que pode falhar e abrir na segunda vez', async () => {
    aberta = { ...ABERTA, status: 'entregue', entregueEm: '2026-12-28T13:40:00.000Z', fotos: [{ id: 'f1', tiradaEm: '2026-12-28T13:40:00.000Z' }] };
    abrir(<VerEntrega />, '/equipe/entregas/ver/?id=a');
    expect(await screen.findByText(/^Entregue em 28\/12/)).toBeInTheDocument();
    const nome = 'Foto da entrega. Toque para ver grande';
    expect(screen.getByAltText(nome)).toHaveAttribute('src', '/api/fotos/entregas/f1');
    fireEvent.error(screen.getByAltText(nome));
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível abrir a foto.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(screen.getByAltText(nome)).toBeInTheDocument();
  });
});

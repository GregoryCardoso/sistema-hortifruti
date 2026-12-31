// @vitest-environment jsdom
// Exportar mês, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import ExportarMes from './exportar/ExportarMes';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const ARQUIVOS = [['notas', 'Notas', 210], ['recebimentos-e-estornos', 'Recebimentos e estornos', 0], ['vendas-na-pedra', 'Vendas na pedra', 1], ['lancamentos', 'Lançamentos', 5000]] as const;
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const exportacao = (mes: string, mesAberto = false) =>
  ok({ mes, mesAberto, arquivos: ARQUIVOS.map(([nome, titulo, linhas]) => ({ nome: `${mes}-${nome}.csv`, titulo, linhas, conteudo: `\uFEFF${mes};${nome};ção\r\n` })) });
const semRede = () => {
  throw new TypeError('sem rede');
};
let api: Record<string, () => Response | Promise<Response>>;
let baixados: { nome: string; url: string }[];
let blobs: File[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T15:00:00Z') });
  api = {
    'GET /api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /api/financeiro/exportar?mes=2026-12': () => exportacao('2026-12', true),
    'GET /api/financeiro/exportar?mes=2026-11': () => exportacao('2026-11'),
    'GET /api/financeiro/resumo?mes=2026-12': () => ok({ hoje: '2026-12-30', comprasSemPreco: 3 }),
    'GET /api/financeiro/resumo?mes=2026-11': () => ok({ hoje: '2026-12-30', comprasSemPreco: 0 }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
  baixados = [];
  blobs = [];
  URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => `blob:${blobs.push(blob as File)}`);
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function anotar(this: HTMLAnchorElement) { baixados.push({ nome: this.download, url: this.href }); });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const nome of ['share', 'canShare']) Reflect.deleteProperty(navigator, nome);
});
function abrir(busca = '') {
  window.history.replaceState(null, '', `/equipe/mais/financeiro/exportar/${busca}`);
  return render(<Area><ExportarMes /></Area>, { wrapper: QueryProvider });
}
const compartilhar = (share: () => Promise<void>, canShare = () => true) => Object.assign(navigator, { share: vi.fn(share), canShare });
const botao = (name: string) => screen.getByRole('button', { name });
const texto = () => screen.getByRole('main').textContent!;
const nomes = (mes: string) => ARQUIVOS.map(([nome]) => `${mes}-${nome}.csv`);

test('sem mês no endereço, prepara o de hoje: avisa que ele está aberto, quantas linhas, e baixa os quatro sem mudar um byte', async () => {
  abrir();
  await screen.findByText('Este mês ainda não terminou. Os números podem mudar.');
  expect(texto()).toContain('Dezembro de 2026');
  for (const linhas of ['210 linhas', '0 linhas', '1 linha', '5.000 linhas']) expect(screen.getByText(linhas)).toBeInTheDocument();
  expect(botao('Mês seguinte')).toHaveAttribute('aria-disabled', 'true');
  const esperar = vi.spyOn(globalThis, 'setTimeout');
  for (const [, titulo] of ARQUIVOS) fireEvent.click(botao(`Baixar ${titulo}`));
  expect(baixados).toEqual(nomes('2026-12').map((nome, i) => ({ nome, url: `blob:${i + 1}` })));
  expect(blobs[0].type).toBe('text/csv;charset=utf-8');
  const bytes = new Uint8Array(await new Promise<ArrayBuffer>((resolve) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(leitor.result as ArrayBuffer);
    leitor.readAsArrayBuffer(blobs[0]);
  }));
  expect([...bytes]).toEqual([...new TextEncoder().encode('\uFEFF2026-12;notas;ção\r\n')]);
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  // Cada endereço é solto depois, e não antes de o navegador ler.
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  for (const [soltar, ms] of esperar.mock.calls) if (ms === 60_000) (soltar as () => void)();
  expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:1'], ['blob:2'], ['blob:3'], ['blob:4']]);
  expect(localStorage.length).toBe(1);
  expect(screen.queryByRole('button', { name: 'Enviar os quatro' })).not.toBeInTheDocument();
});

test('trocar de mês rápido, com respostas fora de ordem, nunca baixa o mês errado', async () => {
  let responder: (res: Response) => void = () => {};
  api['GET /api/financeiro/exportar?mes=2026-12'] = () => new Promise((resolve) => (responder = resolve));
  abrir('?mes=2026-12');
  fireEvent.click(await screen.findByRole('button', { name: 'Mês anterior' }));
  await screen.findByRole('button', { name: 'Baixar Notas' });
  await act(async () => responder(exportacao('2026-12', true)));
  expect(window.location.search).toBe('?mes=2026-11');
  expect(texto()).toContain('Novembro de 2026');
  expect(texto()).not.toContain('ainda não terminou');
  fireEvent.click(botao('Baixar Notas'));
  // Indo para dezembro, que ainda não chegou, não há o que baixar.
  fireEvent.click(botao('Mês seguinte'));
  expect(screen.queryByRole('button', { name: /^Baixar/ })).not.toBeInTheDocument();
  await act(async () => responder(exportacao('2026-12', true)));
  fireEvent.click(await screen.findByRole('button', { name: 'Baixar Notas' }));
  expect(baixados.map(({ nome }) => nome)).toEqual(['2026-11-notas.csv', '2026-12-notas.csv']);
});

test('enviar os quatro: um compartilhar por vez, cancelar não é erro, outra falha avisa', async () => {
  let desfecho: (err?: Error) => void = () => {};
  compartilhar(() => new Promise((resolve, reject) => (desfecho = (err) => (err ? reject(err) : resolve()))));
  abrir('?mes=2026-11');
  const enviar = await screen.findByRole('button', { name: 'Enviar os quatro' });
  fireEvent.click(enviar);
  fireEvent.click(enviar);
  expect(navigator.share).toHaveBeenCalledTimes(1);
  const { files } = vi.mocked(navigator.share).mock.calls[0][0]!;
  expect(files!.map(({ name }) => name)).toEqual(nomes('2026-11'));
  await act(async () => desfecho(new DOMException('fechou', 'AbortError')));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(enviar);
  await act(async () => desfecho(new DOMException('não pode', 'NotAllowedError')));
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível enviar. Baixe os arquivos.');
  expect(navigator.share).toHaveBeenCalledTimes(2);
});

test('se o aparelho não aceita os arquivos, o botão de enviar não aparece', async () => {
  compartilhar(async () => {}, () => false);
  abrir();
  await screen.findByRole('button', { name: 'Baixar Notas' });
  expect(screen.queryByRole('button', { name: 'Enviar os quatro' })).not.toBeInTheDocument();
});

test('compra sem preço: o aviso não segura os botões, e a falha dele também é dita', async () => {
  let responder: (res: Response) => void = () => {};
  api['GET /api/financeiro/resumo?mes=2026-12'] = () => new Promise((resolve) => (responder = resolve));
  api['GET /api/financeiro/resumo?mes=2026-11'] = semRede;
  abrir();
  await screen.findByRole('button', { name: 'Baixar Notas' });
  expect(screen.getByRole('link', { name: 'Pôr preços' })).toBeVisible();
  await act(async () => responder(ok({ hoje: '2026-12-30', comprasSemPreco: 3 })));
  await screen.findByText('3 lançamentos da coleta sem preço ficaram fora.');
  expect(screen.getByRole('link', { name: 'Pôr preços' })).toHaveAttribute('href', expect.stringMatching(/^\/equipe\/coleta\/precos\/?$/));
  fireEvent.click(botao('Mês anterior'));
  await screen.findByText('Não foi possível conferir se há lançamento da coleta sem preço.');
  expect(await screen.findByRole('button', { name: 'Baixar Notas' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Pôr preços' })).toBeVisible();
});

test('sem conexão e mês recusado: diz o que houve, sem nada para baixar', async () => {
  api['GET /api/financeiro/exportar?mes=2026-12'] = semRede;
  api['GET /api/financeiro/exportar?mes=2027-01'] = () => resposta({ success: false, error: { code: 'DATA_INVALIDA', message: 'Escolha até o mês de hoje.', field: 'mes' } }, 400);
  api['GET /api/financeiro/resumo?mes=2027-01'] = api['GET /api/financeiro/exportar?mes=2027-01'];
  abrir('?mes=2027-01');
  expect(await screen.findByText('Escolha até o mês de hoje.')).toBeInTheDocument();
  fireEvent.click(botao('Mês anterior'));
  const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
  expect(screen.queryByRole('button', { name: /^Baixar/ })).not.toBeInTheDocument();
  api['GET /api/financeiro/exportar?mes=2026-12'] = () => exportacao('2026-12', true);
  fireEvent.click(tentar);
  await waitFor(() => expect(botao('Baixar Lançamentos')).toBeInTheDocument());
});

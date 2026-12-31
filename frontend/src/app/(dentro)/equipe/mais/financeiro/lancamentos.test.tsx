// @vitest-environment jsdom
// Lançar, ver, marcar como paga, pôr foto e anular, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { reduzirFoto } from '@/lib/foto';
import type { Lancamento } from '@/types/api';
import AnularNoFinanceiro from './anular/AnularNoFinanceiro';
import LancarNoFinanceiro from './lancar/LancarNoFinanceiro';
import VerLancamento from './lancamento/VerLancamento';
import ListaDeLancamentos from './lancamentos/ListaDeLancamentos';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/foto', async (original) => ({ ...(await original<object>()), reduzirFoto: vi.fn() }));

const RAIZ = '/equipe/mais/financeiro/';
const HOJE = '2026-12-30';
const FOTO = new Blob(['x'], { type: 'image/jpeg' });
const DESPESA: Lancamento = {
  id: 'l1', tipo: 'despesa', categoria: 'Combustível', descricao: null, valorCentavos: 12000, data: HOJE, pagoEm: null, metodo: null, socio: null,
  temComprovante: false, criadoPor: 'Tio', criadoEm: '2026-12-30T13:42:00.000Z', pagoPor: null, anulacao: null,
};
const OPCOES = {
  hoje: HOJE,
  categorias: [
    { id: 'comb', nome: 'Combustível', tipo: 'despesa' }, { id: 'compra', nome: 'Compra de mercadoria', tipo: 'despesa' },
    { id: 'outras', nome: 'Outras receitas', tipo: 'receita_avulsa' }, { id: 'ret', nome: 'Retirada de sócio', tipo: 'retirada' },
  ],
  socios: [{ id: 's1', nome: 'Tia' }, { id: 's2', nome: 'Tio' }],
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string) => resposta({ success: false, error: { code, message } }, status);
const semRede = () => {
  throw new TypeError('sem rede');
};
let aberto: Lancamento;
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  aberto = DESPESA;
  api = {
    'GET /api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /api/financeiro/opcoes': () => ok(OPCOES),
    'GET /api/financeiro/lancamentos/l1': () => ok({ hoje: HOJE, lancamento: aberto }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
  vi.mocked(reduzirFoto).mockResolvedValue(FOTO);
  URL.createObjectURL = vi.fn(() => 'blob:foto');
  URL.revokeObjectURL = vi.fn();
  // O jsdom não tem diálogo.
  HTMLDialogElement.prototype.showModal = function abrirDialogo() { this.open = true; };
  HTMLDialogElement.prototype.close = function fechar() { this.open = false; this.dispatchEvent(new Event('close')); };
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', RAIZ + endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const limpo = (el: Element) => el.textContent!.replaceAll('\u00a0', ' ');
const texto = () => limpo(screen.getByRole('main'));
const pagina = () => limpo(document.body);
const chamadas = (metodo: string) => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === metodo);
const enviados = () => chamadas('POST').map(([, opcoes]) => JSON.parse(opcoes!.body as string));
const botao = (name: string | RegExp) => screen.getByRole('button', { name });
const pergunta = () => screen.getByRole('dialog');
const confirmar = (nome = 'Lançar') => fireEvent.click(within(pergunta()).getByRole('button', { name: nome }));
const opcao = (nome: string) => fireEvent.click(screen.getByRole('radio', { name: nome }));
const digitar = (rotulo: string, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
const escolherFoto = () => fireEvent.change(screen.getByLabelText('Foto do comprovante', { selector: 'input' }), { target: { files: [new File(['x'], 'x.jpg')] } });
async function abrirLancar(tipo: string) {
  abrir(<LancarNoFinanceiro />, 'lancar/');
  fireEvent.click(await screen.findByRole('radio', { name: tipo }));
}
async function despesaPaga() {
  await abrirLancar('Despesa');
  digitar('Valor, em R$', '120');
  digitar('Categoria', 'comb');
  opcao('Sim');
  opcao('Pix');
}

test('despesa: nada vem escolhido, o que falta é dito em cada campo, e a sem resposta repete o mesmo id', async () => {
  abrir(<LancarNoFinanceiro />, 'lancar/');
  fireEvent.click(await screen.findByRole('button', { name: 'Lançar' }));
  expect(screen.getByRole('group', { name: 'O que é' })).toHaveAccessibleDescription('Escolha despesa, outra receita ou retirada.');
  opcao('Despesa');
  fireEvent.click(botao('Lançar'));
  for (const falta of ['Digite o valor.', 'Escolha uma categoria da lista.', 'Diga se já foi pago.']) expect(screen.getByText(falta)).toBeInTheDocument();
  expect(screen.getByLabelText('Valor, em R$')).toHaveFocus();
  expect(screen.getByLabelText('Data')).toHaveValue(HOJE);
  digitar('Valor, em R$', '120');
  digitar('Categoria', 'compra');
  expect(texto()).toContain('Só para compra que não passou pela Coleta.');
  digitar('Categoria', 'comb');
  expect(texto()).not.toContain('Só para compra');
  opcao('Sim');
  opcao('Pix');
  digitar('Descrição (opcional)', '  Posto   da estrada ');
  api['POST /api/financeiro/lancamentos'] = semRede;
  fireEvent.click(botao('Lançar'));
  expect(limpo(pergunta())).toContain('Lançar despesa de R$ 120,00 em Combustível?30/12/2026. Paga em 30/12/2026, em Pix.');
  confirmar();
  expect(await within(pergunta()).findByRole('alert')).toHaveTextContent('Tente de novo: não vai lançar duas vezes.');
  api['POST /api/financeiro/lancamentos'] = () => ok({ lancamento: { ...DESPESA, pagoEm: HOJE, metodo: 'pix', descricao: 'Posto da estrada' }, repetido: true });
  confirmar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${RAIZ}lancamentos/`));
  const [um, dois] = enviados();
  expect(um).toEqual({ id: expect.any(String), tipo: 'despesa', categoriaId: 'comb', valorCentavos: 12000, data: HOJE, pagoEm: HOJE, metodo: 'pix', descricao: 'Posto da estrada' });
  expect(dois).toEqual(um);
  expect(pagina()).not.toContain('O primeiro envio');
});

test('trocar o tipo limpa o que era do outro, e cada tipo só manda o que é dele', async () => {
  await despesaPaga();
  opcao('Retirada');
  digitar('Quem retirou', 's2');
  expect(screen.queryByLabelText('Categoria')).not.toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Pix' })).not.toBeChecked();
  api['POST /api/financeiro/lancamentos'] = () => recusa(400, 'VALOR_INVALIDO', 'Valor recusado.');
  fireEvent.click(botao('Lançar'));
  expect(limpo(pergunta())).toContain('Lançar retirada de R$ 120,00 para Tio?');
  confirmar();
  await within(pergunta()).findByRole('alert');
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Voltar' }));
  opcao('Outra receita');
  expect(texto()).toContain('Não lance aqui pagamento de nota nem venda na pedra.');
  digitar('Categoria', 'outras');
  opcao('Dinheiro');
  // Tocar na marcada desmarca.
  opcao('Dinheiro');
  fireEvent.click(botao('Lançar'));
  confirmar();
  await waitFor(() => expect(enviados()).toHaveLength(2));
  const id = expect.any(String);
  expect(enviados()).toEqual([
    { id, tipo: 'retirada', categoriaId: 'ret', valorCentavos: 12000, data: HOJE, socioId: 's2' },
    { id, tipo: 'receita_avulsa', categoriaId: 'outras', valorCentavos: 12000, data: HOJE },
  ]);
});

test('o primeiro envio tinha chegado com outro valor: diz o que ficou, abre o lançamento e não manda a foto', async () => {
  api['POST /api/financeiro/lancamentos'] = () => ok({ lancamento: { ...DESPESA, valorCentavos: 9900 }, repetido: true });
  await despesaPaga();
  escolherFoto();
  await screen.findByAltText('Foto que você escolheu');
  fireEvent.click(botao('Lançar'));
  confirmar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${RAIZ}lancamento/?id=l1`));
  expect(pagina()).toContain('Ficou: Despesa de R$ 99,00, Combustível, 30/12/2026. A pagar. A foto não foi enviada.');
  expect(pagina()).not.toContain('Despesa lançada');
  expect(chamadas('PUT')).toHaveLength(0);
});

test('a foto falhou depois de lançar: diz só isso e abre o lançamento', async () => {
  api['POST /api/financeiro/lancamentos'] = () => ok({ lancamento: { ...DESPESA, pagoEm: HOJE, metodo: 'pix' }, repetido: false });
  api['PUT /api/financeiro/lancamentos/l1/comprovante'] = () => recusa(400, 'FOTO_INVALIDA', 'Foto inválida.');
  await despesaPaga();
  escolherFoto();
  await screen.findByAltText('Foto que você escolheu');
  fireEvent.click(botao('Lançar'));
  confirmar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${RAIZ}lancamento/?id=l1`));
  expect(pagina()).toContain('A despesa foi lançada, mas a foto não foi enviada.');
  expect(pagina()).not.toContain('Despesa lançada');
  expect(chamadas('PUT')[0][1]!.body).toBe(FOTO);
});

test('Lançamentos: situação de cada um, e trocar de mês nunca mostra um com o nome de outro', async () => {
  const lancamentos = [
    DESPESA, { ...DESPESA, id: 'l2', pagoEm: '2026-12-28' }, { ...DESPESA, id: 'l5', pagoEm: '2027-01-05' }, { ...DESPESA, id: 'l3', tipo: 'retirada', categoria: 'Retirada de sócio', socio: 'Tia', pagoEm: HOJE },
    { ...DESPESA, id: 'l4', valorCentavos: 500, anulacao: { por: 'Tio', em: DESPESA.criadoEm, motivo: 'Valor errado' } },
  ];
  let responder: (res: Response) => void = () => {};
  api['GET /api/financeiro/lancamentos'] = () => ok({ hoje: HOJE, mes: '2026-12', meses: ['2026-12', '2026-11'], lancamentos });
  api['GET /api/financeiro/lancamentos?mes=2026-11'] = () => new Promise((resolve) => (responder = resolve));
  abrir(<ListaDeLancamentos />, 'lancamentos/');
  await screen.findByLabelText('Mês');
  expect(screen.getAllByRole('listitem').filter((el) => el.closest('main')).map(limpo)).toEqual([
    'CombustívelR$ 120,0030/12A pagar', 'CombustívelR$ 120,0030/12Pago em 28/12', 'CombustívelR$ 120,0030/12Pago em 05/01/2027', 'Retirada de sócio: TiaR$ 120,0030/12', 'CombustívelR$ 5,0030/12Anulado',
  ]);
  expect(limpo(document.querySelector('main s')!)).toBe('R$ 5,00');
  digitar('Mês', '2026-11');
  await waitFor(() => expect(screen.getByLabelText('Mês')).toHaveValue('2026-11'));
  expect(texto()).not.toContain('Combustível');
  await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/financeiro/lancamentos?mes=2026-11', expect.anything()));
  responder(ok({ hoje: HOJE, mes: '2026-11', meses: ['2026-12'], lancamentos: [] }));
  expect(await screen.findByText('Nenhum lançamento neste mês.')).toBeInTheDocument();
  expect(screen.getByLabelText('Mês')).toHaveValue('2026-11');
});

test('marcar como paga: continua na tela, já paga; se outra pessoa marcou antes, diz como ficou', async () => {
  for (const repetido of [false, true]) {
    aberto = DESPESA;
    api['POST /api/financeiro/lancamentos/l1/pagar'] = () => {
      aberto = { ...DESPESA, pagoEm: repetido ? '2026-12-28' : HOJE, pagoPor: 'Tia' };
      return ok({ lancamento: aberto, repetido });
    };
    abrir(<VerLancamento />, 'lancamento/?id=l1');
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como paga' }));
    confirmar('Marcar');
    await waitFor(() => expect(texto()).toContain(repetido ? 'SituaçãoPaga em 28/12/2026' : 'SituaçãoPaga em 30/12/2026'));
    expect(screen.queryByRole('button', { name: 'Marcar como paga' })).not.toBeInTheDocument();
    if (repetido) expect(pagina()).toContain('já estava marcada como paga, e nada mudou. Ficou: Paga em 28/12/2026.');
    expect(pagina().includes('Despesa marcada como paga.')).toBe(!repetido);
    cleanup();
  }
  expect(enviados()).toEqual([{ pagoEm: HOJE }, { pagoEm: HOJE }]);
  expect(router.replace).not.toHaveBeenCalled();
});

test('pôr foto depois: sem resposta, a foto fica; se já havia uma, não diz que guardou', async () => {
  api['PUT /api/financeiro/lancamentos/l1/comprovante'] = semRede;
  abrir(<VerLancamento />, 'lancamento/?id=l1');
  await screen.findByRole('button', { name: 'Pôr foto do comprovante' });
  escolherFoto();
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar foto' }));
  expect(await screen.findByText(/Sua foto continua aqui/)).toBeInTheDocument();
  api['PUT /api/financeiro/lancamentos/l1/comprovante'] = () => {
    aberto = { ...DESPESA, temComprovante: true };
    return ok({ lancamento: aberto, repetido: true });
  };
  fireEvent.click(botao('Guardar foto'));
  expect(await screen.findByAltText('Foto do comprovante. Toque para ver grande')).toHaveAttribute('src', '/api/fotos/comprovantes/l1');
  expect(pagina()).toContain('ela não foi trocada. Confira se é a certa.');
  expect(pagina()).not.toContain('Foto guardada.');
  expect(screen.queryByRole('button', { name: /Pôr foto|Guardar foto/ })).not.toBeInTheDocument();
});

test('anulado: mostra o motivo e não oferece nada; anular de novo diz o motivo que ficou', async () => {
  const anulado = { ...DESPESA, anulacao: { por: 'Tia', em: DESPESA.criadoEm, motivo: 'Data errada' } };
  api['POST /api/financeiro/lancamentos/l1/anular'] = () => ok({ lancamento: anulado });
  abrir(<AnularNoFinanceiro />, 'anular/?lancamento=l1');
  fireEvent.click(await screen.findByRole('radio', { name: 'Valor errado' }));
  fireEvent.click(botao('Anular lançamento'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`${RAIZ}lancamento/?id=l1`));
  expect(pagina()).toContain('já tinha sido anulada por Tia. Ficou o primeiro motivo: Data errada.');
  expect(pagina()).not.toContain('Lançamento anulado.');
  cleanup();
  aberto = anulado;
  abrir(<VerLancamento />, 'lancamento/?id=l1');
  await screen.findByText(/^Anulado em 30\/12, 10:42, por Tia\. Motivo: Data errada/);
  expect(within(screen.getByRole('main')).queryAllByRole('button')).toHaveLength(0);
  expect(within(screen.getByRole('main')).queryAllByRole('link')).toHaveLength(0);
});

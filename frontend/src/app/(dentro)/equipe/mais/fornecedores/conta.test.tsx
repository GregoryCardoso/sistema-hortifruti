// @vitest-environment jsdom
// A conta do fornecedor, lançar e estornar pagamento, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { ContaDoFornecedor, PagamentoAoFornecedor } from '@/types/api';
import EstornarPagamento from './estornar/EstornarPagamento';
import LancarPagamento from './pagar/LancarPagamento';
import VerFornecedor from './ver/VerFornecedor';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const BASE = '/equipe/mais/fornecedores/';
const VOLTA = `${BASE}ver/?id=f1`;
const doTio: PagamentoAoFornecedor = { id: 'p1', valorCentavos: 80000, metodo: 'pix', pagoEm: '2026-12-28', lancadoPor: 'Tio', lancadoEm: '2026-12-28T13:00:00.000Z', estorno: null };
const estornado: PagamentoAoFornecedor = { ...doTio, id: 'p2', valorCentavos: 100, metodo: 'cheque', estorno: { por: 'Tio', em: '2026-12-30T17:00:00.000Z', motivo: 'Valor errado' } };
const conta: ContaDoFornecedor = {
  hoje: '2026-12-30',
  fornecedor: { id: 'f1', nome: 'João', telefone: '10900000001', ativo: true },
  compradoCentavos: 120000, pagoCentavos: 80000, faltaPagarCentavos: 40000, semPreco: 0, mes: '2026-12', meses: ['2026-12', '2026-11'],
  pagamentos: [doTio, estornado],
  lancamentos: [
    { id: 'l1', nome: 'Tomate italiano', unidade: 'Caixa', conteudo: '20 kg', quantidade: 10, lancadoEm: '2026-12-28T11:40:00.000Z', lancadoPor: 'Rui', precoCentavos: 4000, totalCentavos: 40000, anulacao: null },
    { id: 'l2', nome: 'Rúcula', unidade: 'Molho', conteudo: null, quantidade: 5, lancadoEm: '2026-12-28T11:40:00.000Z', lancadoPor: 'Rui', precoCentavos: null, totalCentavos: null, anulacao: { por: 'Rui', em: '2026-12-30T17:00:00.000Z', motivo: 'Quantidade errada' } },
  ],
};
const novembro: ContaDoFornecedor = { ...conta, mes: '2026-11', pagamentos: [], lancamentos: [] };

const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ success: true, data }), { status });
const recusa = (status: number, code: string, message: string, field?: string) => new Response(JSON.stringify({ success: false, error: { code, message, field } }), { status });
const semRede = () => Promise.reject(new TypeError('Failed to fetch'));

let api: Record<string, () => Response | Promise<Response>>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  const resposta = api[`${init.method} ${url.replace('/api', '')}`];
  if (!resposta) throw new Error(`Chamada sem resposta: ${init.method} ${url}`);
  return resposta();
});
const CONTA = 'GET /fornecedores/f1/conta';
const PAGAR = 'POST /fornecedores/f1/pagamentos';
const ESTORNAR = 'POST /fornecedores/f1/pagamentos/p1/estornar';
const enviados = () => fetchMock.mock.calls.filter(([, init]) => init.method === 'POST').map(([, init]) => JSON.parse(init.body as string));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  api = { 'GET /sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }), [CONTA]: () => ok(conta), [`${CONTA}?mes=2026-12`]: () => ok(conta), [`${CONTA}?mes=2026-11`]: () => ok(novembro) };
  HTMLDialogElement.prototype.showModal = function abrir() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function fechar() {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(endereco: string, conteudo: React.ReactNode) {
  window.history.replaceState(null, '', BASE + endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const botao = (name: string | RegExp) => screen.getByRole('button', { name });
const espaco = (el: HTMLElement) => el.textContent!.replaceAll('\u00a0', ' ');

test('a conta: números, linhas riscadas e "Estornar" só no que vale', async () => {
  abrir('ver/?id=f1', <VerFornecedor />);
  await screen.findByRole('heading', { name: 'João' });
  for (const parte of [
    '(10) 90000-0001', 'Falta pagarR$ 400,00', 'CompradoR$ 1.200,00', 'PagoR$ 800,00', 'Os totais são de todos os meses.', '10 Caixa (20 kg) de Tomate italiano28/12, 08:40, RuiR$ 40,00 cada, R$ 400,00',
    '5 Molho de Rúcula28/12, 08:40, RuiSem preçoAnulado em 30/12, 14:00, por Rui: Quantidade errada', 'R$ 1,00, Cheque, 28/12, TioEstornado em 30/12, 14:00, por Tio: Valor errado',
  ]) expect(texto()).toContain(parte);
  expect(screen.queryByRole('link', { name: 'Pôr preços' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Editar dados' })).toHaveAttribute('href', expect.stringMatching(/editar\/?\?fornecedor=f1$/));
  const estornar = screen.getAllByRole('link', { name: /^Estornar/ });
  expect(estornar).toHaveLength(1);
  expect(estornar[0]).toHaveAccessibleName(/^Estornar R\$.800,00, Pix, 28\/12, Tio$/);
  expect(estornar[0]).toHaveAttribute('href', expect.stringMatching(/estornar\/?\?fornecedor=f1&pagamento=p1&mes=2026-12$/));
  expect(screen.getByRole('link', { name: 'Lançar pagamento' })).toHaveAttribute('href', expect.stringMatching(/pagar\/?\?fornecedor=f1$/));
  expect(document.querySelectorAll('s')).toHaveLength(4);
});

test('com lançamento sem preço, desativado e adiantado', async () => {
  api[CONTA] = () => ok({ ...conta, fornecedor: { ...conta.fornecedor, ativo: false }, faltaPagarCentavos: -50000, semPreco: 3 });
  abrir('ver/?id=f1', <VerFornecedor />);
  await screen.findByRole('link', { name: 'Pôr preços' });
  for (const parte of ['Adiantado, até agoraR$ 500,00', '3 lançamentos sem preço', 'Este fornecedor está desativado.']) expect(texto()).toContain(parte);
  expect(screen.getByRole('link', { name: 'Lançar pagamento' })).toBeInTheDocument();
});

test('trocar o mês: os totais ficam, só as listas carregam; falhou, avisa embaixo, sem afirmar que não há nada', async () => {
  let responder: (r: Response) => void = () => {};
  api[`${CONTA}?mes=2026-11`] = () => new Promise((resolve) => (responder = resolve));
  abrir('ver/?id=f1', <VerFornecedor />);
  const mes = await screen.findByLabelText('Mês');
  fireEvent.change(mes, { target: { value: '2026-11' } });
  expect(await screen.findByText('Carregando...')).toBeInTheDocument();
  expect(texto()).toContain('Falta pagarR$ 400,00');
  expect(screen.getByLabelText('Mês')).toBe(mes);
  expect(mes).toHaveValue('2026-11');
  expect(texto()).not.toContain('Nenhum pagamento');
  await act(async () => responder(recusa(500, 'ERRO', 'Algo deu errado.')));
  expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  expect(texto()).toContain('Falta pagarR$ 400,00');
  expect(texto()).not.toContain('Nenhum pagamento');
  api[`${CONTA}?mes=2026-11`] = () => ok({ ...novembro, faltaPagarCentavos: 100 });
  fireEvent.click(botao('Tentar de novo'));
  expect(await screen.findByText('Nenhum pagamento neste mês.')).toBeInTheDocument();
  expect(screen.getByText('Nenhuma coleta neste mês.')).toBeInTheDocument();
  // Os totais são os da resposta mais nova.
  expect(texto()).toContain('Falta pagarR$ 1,00');
});

test('atualização que falha: os números antigos ficam, com o aviso', async () => {
  abrir('ver/?id=f1', <VerFornecedor />);
  await screen.findByRole('heading', { name: 'João' });
  api[CONTA] = semRede;
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  expect(await screen.findByText('Não foi possível atualizar.')).toBeInTheDocument();
  expect(texto()).toContain('Falta pagarR$ 400,00');
  focusManager.setFocused(undefined);
});

test('fornecedor ou pagamento que não existe, e o já estornado', async () => {
  api['GET /fornecedores/x/conta'] = () => recusa(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado.');
  for (const [endereco, tela] of [
    ['ver/', <VerFornecedor key="1" />], ['ver/?id=x', <VerFornecedor key="2" />], ['pagar/?fornecedor=x', <LancarPagamento key="3" />], ['pagar/', <LancarPagamento key="4" />], ['estornar/?fornecedor=x', <EstornarPagamento key="5" />],
  ] as const) {
    abrir(endereco, tela);
    expect(await screen.findByText('Fornecedor não encontrado.')).toBeInTheDocument();
    cleanup();
  }
  for (const [pagamento, aviso] of [['nada', 'Pagamento não encontrado.'], ['p2', 'Este pagamento já foi estornado.']]) {
    abrir(`estornar/?fornecedor=f1&pagamento=${pagamento}&mes=2026-12`, <EstornarPagamento />);
    expect(await screen.findByText(aviso)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver fornecedor' })).toHaveAttribute('href', expect.stringMatching(/ver\/?\?id=f1$/));
    cleanup();
  }
});

async function abrirPagar() {
  abrir('pagar/?fornecedor=f1', <LancarPagamento />);
  return screen.findByLabelText<HTMLInputElement>('Valor pago, em R$');
}
const digitar = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } });
const pergunta = () => screen.getByRole('dialog');
const abrirPergunta = () => fireEvent.click(botao('Lançar pagamento'));
const confirmar = () => fireEvent.click(within(pergunta()).getByRole('button', { name: 'Lançar' }));

test('pagar: começa vazio, "Usar" preenche, a linha diz como fica, e cada falta tem o seu erro', async () => {
  const valor = await abrirPagar();
  expect(valor).toHaveValue('');
  for (const nome of ['Pix', 'Dinheiro', 'Cartão', 'Cheque']) expect(screen.getByRole('radio', { name: nome })).not.toBeChecked();
  expect(screen.getByLabelText('Quando pagou')).toHaveValue('2026-12-30');
  expect(screen.getByLabelText('Quando pagou')).toHaveAttribute('max', '2026-12-30');
  for (const [digitado, diz] of [['450', 'Vai ficar adiantado R$ 50,00.'], ['300', 'Ainda vai faltar R$ 100,00.'], ['400', 'Paga tudo.'], ['4x', '']]) {
    digitar(valor, digitado);
    expect(espaco(document.getElementById(valor.getAttribute('aria-describedby')!)!)).toBe(diz);
  }
  for (const [digitado, erro] of [['', 'Digite o valor.'], ['0', 'Use um valor de R$ 0,01 a R$ 999.999,99.'], ['1000000', 'Use um valor de R$ 0,01 a R$ 999.999,99.'], ['4x', 'Use só números e vírgula, como 75,50.']]) {
    digitar(valor, digitado);
    abrirPergunta();
    expect([digitado, valor.getAttribute('aria-invalid'), espaco(document.getElementById(valor.getAttribute('aria-describedby')!)!)]).toEqual([digitado, 'true', erro]);
    expect(valor).toHaveFocus();
  }
  fireEvent.click(botao(/^Usar R\$.400,00$/));
  expect(valor).toHaveValue('400,00');
  abrirPergunta();
  expect(screen.getByRole('group', { name: 'Como pagou' })).toHaveAccessibleDescription('Escolha Pix, dinheiro, cartão ou cheque.');
  expect(screen.getByRole('group', { name: 'Como pagou' })).toHaveFocus();
  fireEvent.click(screen.getByRole('radio', { name: 'Cheque' }));
  digitar(screen.getByLabelText('Quando pagou'), '');
  abrirPergunta();
  await waitFor(() => expect(screen.getByLabelText('Quando pagou')).toHaveFocus());
  expect(screen.getByLabelText('Quando pagou')).toHaveAccessibleDescription('Escolha a data.');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(enviados()).toEqual([]);
});

test('pagar: a pergunta avisa do mesmo dia, sem o estornado, e só ela envia; grava e volta para o fornecedor', async () => {
  const valor = await abrirPagar();
  digitar(valor, '450');
  fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
  abrirPergunta();
  expect(espaco(pergunta())).toContain('Lançar R$ 450,00 em Pix para João?Pago em 30/12/2026.');
  expect(espaco(pergunta())).not.toContain('Já há');
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Voltar' }));
  digitar(screen.getByLabelText('Quando pagou'), '2026-12-28');
  abrirPergunta();
  expect(espaco(pergunta())).toContain('Pago em 28/12/2026. Já há um pagamento de R$ 800,00 neste dia.');
  expect(enviados()).toEqual([]);
  api[PAGAR] = () => ok({ pagamento: { ...doTio, id: 'n', valorCentavos: 45000 }, repetido: false }, 201);
  confirmar();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(VOLTA));
  expect(enviados()).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), valorCentavos: 45000, metodo: 'pix', pagoEm: '2026-12-28' }]);
});

test('pagar em outro mês: confere os pagamentos dele, ou diz que não deu', async () => {
  api[`${CONTA}?mes=2026-11`] = semRede;
  const valor = await abrirPagar();
  digitar(valor, '1');
  fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
  digitar(screen.getByLabelText('Quando pagou'), '2026-11-10');
  await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.endsWith('?mes=2026-11'))).toBe(true));
  abrirPergunta();
  expect(espaco(pergunta())).toContain('Não deu para ver se já há pagamento neste dia.');
  cleanup();
  api[`${CONTA}?mes=2026-11`] = () => ok({ ...novembro, pagamentos: [{ ...doTio, pagoEm: '2026-11-10' }, { ...doTio, id: 'p3', pagoEm: '2026-11-10', valorCentavos: 200 }] });
  digitar(await abrirPagar(), '1');
  fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
  digitar(screen.getByLabelText('Quando pagou'), '2026-11-10');
  // A resposta desse mês chega antes do toque.
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  abrirPergunta();
  expect(espaco(pergunta())).toContain('Já há 2 pagamentos neste dia: R$ 800,00 e R$ 2,00.');
});

test.each([['sem rede', semRede], ['504 em HTML', () => new Response('<html>', { status: 504 })], ['500', () => recusa(500, 'ERRO_INTERNO', 'Algo deu errado.')]])(
  'pagar: %s não prova nada: o mesmo id vai de novo, e o que mudou no meio não foi gravado',
  async (_nome, falha) => {
    api[PAGAR] = falha;
    const valor = await abrirPagar();
    digitar(valor, '450');
    fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
    abrirPergunta();
    confirmar();
    expect(await within(pergunta()).findByRole('alert')).toHaveTextContent('Tente de novo: não vai lançar duas vezes.');
    expect(router.replace).not.toHaveBeenCalled();
    fireEvent.click(within(pergunta()).getByRole('button', { name: 'Voltar' }));
    digitar(valor, '500');
    abrirPergunta();
    api[PAGAR] = () => ok({ pagamento: { ...doTio, id: 'n', valorCentavos: 45000, pagoEm: '2026-12-30' }, repetido: true });
    confirmar();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(VOLTA));
    const [primeiro, segundo] = enviados();
    expect(segundo.id).toBe(primeiro.id);
    const aviso = await screen.findByText(/O primeiro envio já tinha chegado/);
    expect(espaco(aviso)).toContain('Ficou: R$ 450,00 em Pix, pago em 30/12/2026. Se estiver errado, estorne e lance de novo.');
    expect(document.body.textContent).not.toContain('Pagamento lançado');
  }
);

test('pagar: `id` já usado só ganha outro se nenhum envio ficou na dúvida', async () => {
  const usado = () => recusa(409, 'ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  const valor = await abrirPagar();
  digitar(valor, '450');
  fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
  abrirPergunta();
  const tentar = async (resposta: () => Response | Promise<Response>, diz: string) => {
    const antes = enviados().length;
    api[PAGAR] = resposta;
    confirmar();
    await waitFor(() => expect(enviados()).toHaveLength(antes + 1));
    await waitFor(() => expect(within(pergunta()).getByRole('alert')).toHaveTextContent(diz));
  };
  await tentar(usado, 'Não foi possível enviar. Tente de novo.');
  await tentar(semRede, 'Sem resposta. Tente de novo: não vai lançar duas vezes.');
  await tentar(usado, 'O primeiro envio pode já ter sido lançado.');
  await tentar(usado, 'O primeiro envio pode já ter sido lançado.');
  const ids = enviados().map(({ id }) => id);
  expect(ids[1]).not.toBe(ids[0]);
  expect(new Set(ids.slice(1)).size).toBe(1);
});

test('estornar: exige motivo, envia, e volta; sem resposta, continua na tela', async () => {
  abrir('estornar/?fornecedor=f1&pagamento=p1&mes=2026-12', <EstornarPagamento />);
  await screen.findByText('Ele deixa de contar e continua na lista, como estornado.');
  expect(texto()).toContain('R$ 800,00, Pix, 28/12, Tio');
  fireEvent.click(botao('Estornar pagamento'));
  expect(enviados()).toEqual([]);
  fireEvent.click(screen.getByRole('radio', { name: 'Lançado duas vezes' }));
  api[ESTORNAR] = semRede;
  fireEvent.click(botao('Estornar pagamento'));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(router.replace).not.toHaveBeenCalled();
  api[ESTORNAR] = () => ok({ pagamento: { ...estornado, id: 'p1' } });
  fireEvent.click(botao('Estornar pagamento'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(VOLTA));
  expect(enviados().at(-1)).toEqual({ motivo: 'Lançado duas vezes' });
});

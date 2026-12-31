// @vitest-environment jsdom
// Receber, usar crédito e estornar, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { dividir } from '@/lib/recebimentos';
import type { AReceber, PagamentoAberto } from '@/types/api';
import ReceberDoCliente from './cliente/ReceberDoCliente';
import UsarCredito from './credito/UsarCredito';
import EstornarRecebido from './estornar/EstornarRecebido';
import ListaAReceber from './ListaAReceber';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const JOAO: AReceber = {
  id: 'c1', nome: 'Mercado do João', saldoCentavos: 79000, creditoCentavos: 5000,
  notas: [{ id: 'a', numero: 152, saldoCentavos: 30000 }, { id: 'b', numero: 160, saldoCentavos: 19000 }, { id: 'c', numero: 171, saldoCentavos: 30000 }],
};
const PAGO: PagamentoAberto = {
  id: 'p1', clienteId: 'c1', cliente: 'Mercado do João', valorCentavos: 20000, metodo: 'pix', recebidoEm: '2026-12-28T13:42:00.000Z', recebidoPor: 'Rui', estornadoEm: null, estorno: null, sobraCentavos: 5000,
  aplicacoes: [
    { id: 'x1', notaId: 'a', numero: 152, valorCentavos: 10000, doCredito: false, por: 'Rui', em: '2026-12-28T13:42:00.000Z', desfeitaEm: null },
    { id: 'x2', notaId: 'b', numero: 160, valorCentavos: 5000, doCredito: true, por: 'Tio', em: '2026-12-29T13:42:00.000Z', desfeitaEm: null },
  ],
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string) => resposta({ success: false, error: { code, message } }, status);
const semRede = () => {
  throw new TypeError('sem rede');
};
let clientes: AReceber[];
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  clientes = [JOAO];
  api = {
    'GET /api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    'GET /api/receber': () => ok({ clientes }),
    'GET /api/pagamentos/p1': () => ok({ pagamento: PAGO }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, { method }: RequestInit) => api[`${method} ${url}`]()));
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
  window.history.replaceState(null, '', endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
const limpo = (el: Element) => el.textContent!.replaceAll('\u00a0', ' ');
const texto = () => limpo(screen.getByRole('main'));
const enviados = () => vi.mocked(fetch).mock.calls.filter(([, opcoes]) => opcoes?.method === 'POST').map(([, opcoes]) => JSON.parse(opcoes!.body as string));
const botao = (name: string | RegExp) => screen.getByRole('button', { name });
const pergunta = () => screen.getByRole('dialog');
const marcar = (nome: RegExp) => fireEvent.click(screen.getByRole('checkbox', { name: nome }));

// Os mesmos casos de `dividir` no servidor.
test('a prévia divide igual à API', () => {
  const notas = [30000, 10000, 20000].map((saldoCentavos, i) => ({ id: 'abc'[i], numero: i, saldoCentavos }));
  const em = (valor: number) => { const { partes, sobraCentavos } = dividir(valor, notas); return [[...partes].map(([id, v]) => `${id}${v}`).join(), sobraCentavos]; };
  expect([1, 30000, 45000, 60000, 65000].map(em)).toEqual([['a1', 0], ['a30000', 0], ['a30000,b10000,c5000', 0], ['a30000,b10000,c20000', 0], ['a30000,b10000,c20000', 5000]]);
});

test('Receber: busca, saldo e crédito; quem só tem crédito fica no fim, sem link', async () => {
  clientes = [{ id: 'c2', nome: 'Ana', saldoCentavos: 0, notas: [], creditoCentavos: 100 }, JOAO];
  abrir(<ListaAReceber />, '/equipe/receber/');
  await screen.findByRole('link', { name: /Mercado do João/ });
  expect(texto()).toContain('Mercado do JoãoR$ 790,003 notas em abertoCrédito R$ 50,00Sem nota em abertoAnaCrédito R$ 1,00');
  expect(screen.queryByRole('link', { name: /Ana/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Buscar cliente'), { target: { value: 'joao' } });
  expect(texto()).not.toContain('Ana');
});

test('receber: nada vem escolhido, a prévia divide, e o envio leva o saldo visto; sem resposta, repete o mesmo id', async () => {
  abrir(<ReceberDoCliente />, '/equipe/receber/cliente/?id=c1');
  fireEvent.click(await screen.findByRole('button', { name: 'Lançar pagamento' }));
  expect(await screen.findByText('Marque ao menos uma nota.')).toBeInTheDocument();
  marcar(/0152/);
  marcar(/0160/);
  fireEvent.change(screen.getByLabelText('Valor recebido, em R$'), { target: { value: '450' } });
  expect(texto()).toContain('Nota 0152, R$ 300,00Paga tudo.');
  expect(texto()).toContain('Paga R$ 150,00. Falta R$ 40,00.');
  expect(texto()).toContain('Ainda vai faltar R$ 40,00 destas notas.');
  fireEvent.click(botao('Lançar pagamento'));
  expect(await screen.findByText('Escolha como pagou.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
  fireEvent.click(botao('Lançar pagamento'));
  expect(limpo(pergunta())).toContain('Lançar R$ 450,00 em Pix de Mercado do João?Nota 0152: R$ 300,00. Nota 0160: R$ 150,00.');
  api['POST /api/pagamentos'] = semRede;
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Lançar' }));
  expect(await within(pergunta()).findByRole('alert')).toHaveTextContent('Sem resposta do sistema. Tente de novo: não vai lançar duas vezes.');
  api['POST /api/pagamentos'] = () => ok({ pagamento: { valorCentavos: 45000, metodo: 'pix', notas: [{ numero: 160, valorCentavos: 15000 }, { numero: 152, valorCentavos: 30000 }] }, repetido: true });
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Lançar' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/receber/'));
  const [um, dois] = enviados();
  expect(um).toEqual({ id: expect.any(String), clienteId: 'c1', valorCentavos: 45000, metodo: 'pix', notas: [{ id: 'a', saldoVistoCentavos: 30000 }, { id: 'b', saldoVistoCentavos: 19000 }] });
  expect(dois).toEqual(um);
});

test('o saldo mudou: "Ver como ficou" busca de novo, guarda valor, forma e marcas, e dá para lançar', async () => {
  abrir(<ReceberDoCliente />, '/equipe/receber/cliente/?nota=b');
  await waitFor(() => expect(screen.getByRole('checkbox', { name: /0160/ })).toBeChecked());
  fireEvent.click(botao(/^Usar R\$\s190,00/));
  fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro' }));
  api['POST /api/pagamentos'] = () => recusa(409, 'SALDO_MUDOU', 'O saldo da nota 0160 mudou.');
  for (let vez = 0; vez < 2; vez += 1) {
    fireEvent.click(botao('Lançar pagamento'));
    fireEvent.click(within(pergunta()).getByRole('button', { name: 'Lançar' }));
    await within(pergunta()).findByRole('alert');
    fireEvent.click(within(pergunta()).getByRole('button', { name: 'Voltar' }));
    // Tentar com o saldo velho não reabre a pergunta: leva a "Ver como ficou".
    fireEvent.click(botao('Lançar pagamento'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toContainElement(botao('Ver como ficou'));
    clientes = [{ ...JOAO, notas: [JOAO.notas[0], { ...JOAO.notas[1], saldoCentavos: 9000 - vez }] }];
    fireEvent.click(botao('Ver como ficou'));
    await waitFor(() => expect(texto()).toContain(vez === 0 ? 'Nota 0160, R$ 90,00' : 'Nota 0160, R$ 89,99'));
    expect(screen.queryByRole('button', { name: 'Ver como ficou' })).not.toBeInTheDocument();
  }
  expect(screen.getByLabelText('Valor recebido, em R$')).toHaveValue('190,00');
  expect(screen.getByRole('radio', { name: 'Dinheiro' })).toBeChecked();
  expect(texto()).toContain('Vai sobrar R$ 100,01, que fica de crédito.');
});

test('usar crédito: o que couber nas notas marcadas', async () => {
  api['POST /api/pagamentos/credito'] = () => ok({ uso: { notas: [{ numero: 152, valorCentavos: 5000 }] }, repetido: false });
  abrir(<UsarCredito />, '/equipe/receber/credito/?cliente=c1');
  await screen.findByRole('button', { name: 'Marcar todas' });
  marcar(/0152/);
  fireEvent.click(botao(/^Usar R\$\s50,00 de crédito/));
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Usar crédito' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/receber/'));
  expect(enviados()).toEqual([{ id: expect.any(String), clienteId: 'c1', creditoVistoCentavos: 5000, notas: [{ id: 'a', saldoVistoCentavos: 30000 }] }]);
});

test('estornar: mostra tudo o que volta a dever e manda as aplicações vistas', async () => {
  api['POST /api/pagamentos/p1/estornar'] = () => ok({ pagamento: PAGO });
  abrir(<EstornarRecebido />, '/equipe/receber/estornar/?pagamento=p1');
  fireEvent.click(await screen.findByRole('radio', { name: 'Valor errado' }));
  expect(texto()).toContain('Nota 0152: R$ 100,00Nota 0160, do crédito: R$ 50,00Também saem R$ 50,00 do crédito do cliente.');
  fireEvent.click(botao('Estornar pagamento'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/equipe/receber/pagamento/?id=p1'));
  expect(enviados()).toEqual([{ motivo: 'Valor errado', aplicacoesVistas: ['x1', 'x2'] }]);
});

test('o primeiro envio tinha chegado com outra nota: a tela diz onde o dinheiro ficou, no pagamento e no crédito', async () => {
  const chegou = [{ numero: 152, valorCentavos: 5000 }];
  api['POST /api/pagamentos'] = () => ok({ pagamento: { valorCentavos: 5000, metodo: 'pix', notas: chegou }, repetido: true });
  api['POST /api/pagamentos/credito'] = () => ok({ uso: { notas: chegou }, repetido: true });
  abrir(<ReceberDoCliente />, '/equipe/receber/cliente/?nota=c');
  await waitFor(() => expect(screen.getByRole('checkbox', { name: /0171/ })).toBeChecked());
  fireEvent.change(screen.getByLabelText('Valor recebido, em R$'), { target: { value: '50' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
  fireEvent.click(botao('Lançar pagamento'));
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Lançar' }));
  await waitFor(() => expect(limpo(document.body)).toContain('O primeiro envio já tinha chegado. Ficou R$ 50,00 em Pix, de Mercado do João. Nota 0152: R$ 50,00.'));
  expect(limpo(document.body)).not.toContain('Recebido R$');
  cleanup();

  abrir(<UsarCredito />, '/equipe/receber/credito/?cliente=c1');
  await screen.findByRole('button', { name: 'Marcar todas' });
  fireEvent.click(botao('Usar crédito'));
  expect(screen.getByRole('group', { name: 'Notas' })).toHaveFocus();
  marcar(/0171/);
  fireEvent.click(botao(/^Usar R\$\s50,00 de crédito/));
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Usar crédito' }));
  await waitFor(() => expect(limpo(document.body)).toContain('O crédito de Mercado do João ficou assim: Nota 0152: R$ 50,00.'));
  expect(limpo(document.body)).not.toContain('Crédito usado em');
});

test('saiu antes da resposta, e o que chegou foi outro valor: só um aviso, o certo', async () => {
  let responder: (res: Response) => void = () => {};
  api['POST /api/pagamentos'] = () => new Promise((resolve) => (responder = resolve));
  const { rerender } = abrir(<ReceberDoCliente />, '/equipe/receber/cliente/?nota=b');
  await waitFor(() => expect(screen.getByRole('checkbox', { name: /0160/ })).toBeChecked());
  fireEvent.click(botao(/^Usar R\$\s190,00/));
  fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
  fireEvent.click(botao('Lançar pagamento'));
  fireEvent.click(within(pergunta()).getByRole('button', { name: 'Lançar' }));
  await waitFor(() => expect(enviados()).toHaveLength(1));
  window.history.replaceState(null, '', '/equipe/receber/');
  rerender(<Area><ListaAReceber /></Area>);
  responder(ok({ pagamento: { valorCentavos: 10000, metodo: 'pix', notas: [{ numero: 160, valorCentavos: 10000 }] }, repetido: true }));
  await waitFor(() => expect(limpo(document.body)).toContain('Ficou R$ 100,00 em Pix'));
  fireEvent.click(botao('Entendi'));
  await waitFor(() => expect(limpo(document.body)).not.toContain('Ficou R$ 100,00'));
  expect(limpo(document.body)).not.toContain('Recebido R$');
  expect(limpo(document.body)).not.toContain('foi lançado');
});

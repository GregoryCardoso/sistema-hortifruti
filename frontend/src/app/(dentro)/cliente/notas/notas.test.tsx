// @vitest-environment jsdom
// Notas do cliente: a lista com filtro e mais antigas, a nota inteira e as ligações do Início e do Pedido, com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { ItemDoPedido, MinhaNota, MinhaNotaAberta, Pedido } from '@/types/api';
import Inicio from '../inicio/Inicio';
import VerPedido from '../pedidos/ver/VerPedido';
import ListaDeMinhasNotas from './ListaDeMinhasNotas';
import VerMinhaNota from './ver/VerMinhaNota';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/navegar', () => ({ abrirDoZero: vi.fn() }));

const nota = (numero: number, dados: Partial<MinhaNota> = {}): MinhaNota => ({
  id: `n${numero}`, numero, dataEntrega: '2026-12-30', endereco: 'Rua das Flores, 120', totalCentavos: 19000, pagoCentavos: 15000, saldoCentavos: 4000, situacaoPagamento: 'parcial', ...dados,
});
const item = (dados: Partial<ItemDoPedido>): ItemDoPedido => ({
  id: 'i', produtoUnidadeId: 'cx', nome: 'Tomate italiano', unidade: 'Caixa', conteudo: null, aceitaFracao: false, quantidadePedida: 1, quantidade: 1, precoCentavos: 7500, subtotalCentavos: 7500,
  situacao: 'ok', nomeDigitado: null, observacao: null, motivoDaRecusa: null, editado: false, mudancas: [], ...dados,
});
const mudanca = { qtdAntes: 3, qtdDepois: 2, precoAntesCentavos: 7500, precoDepoisCentavos: 7500, motivo: 'Faltou na lavoura', em: '2026-12-29T18:00:00.000Z' };
const ABERTA: MinhaNotaAberta = {
  ...nota(160), entregueEm: '2026-12-30T13:40:00.000Z', fotos: [{ id: 'f1', tiradaEm: '2026-12-30T13:40:00.000Z' }],
  pedidos: [
    { id: 'p1', criadoEm: '2026-12-29T17:10:00.000Z', pelaEquipe: false, status: 'enviado', motivoCancelamento: null, observacao: 'Sem folha murcha', itens: [
      item({ id: 'i1', quantidadePedida: 3, quantidade: 2, subtotalCentavos: 15000, editado: true, mudancas: [mudanca] }),
      item({ id: 'i2', nome: 'Jiló', produtoUnidadeId: null, nomeDigitado: 'jiló', situacao: 'recusado', precoCentavos: null, subtotalCentavos: null, motivoDaRecusa: 'Não tem', mudancas: [mudanca] }),
    ] },
    { id: 'p2', criadoEm: '2026-12-29T19:00:00.000Z', pelaEquipe: true, status: 'enviado', motivoCancelamento: null, observacao: null, itens: [item({ id: 'i3', nome: 'Alface', precoCentavos: 4000, subtotalCentavos: 4000 })] },
    { id: 'p3', criadoEm: '2026-12-29T20:00:00.000Z', pelaEquipe: false, status: 'cancelado', motivoCancelamento: 'Produto acabou', observacao: null, itens: [item({ id: 'i4', nome: 'Couve' })] },
  ],
  pagamentos: [
    { valorCentavos: 10000, metodo: 'pix', recebidoEm: '2026-12-30T14:00:00.000Z', doCredito: false, estorno: null },
    { valorCentavos: 5000, metodo: 'dinheiro', recebidoEm: '2026-12-30T14:00:00.000Z', doCredito: true, estorno: null },
    { valorCentavos: 4000, metodo: 'cartao', recebidoEm: '2026-12-30T15:00:00.000Z', doCredito: false, estorno: { em: '2026-12-31T01:00:00.000Z', motivo: 'O dinheiro não caiu' } },
  ],
};

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (status: number, code: string, message: string) => resposta({ success: false, error: { code, message } }, status);
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  api = { '/api/sessao': () => ok({ usuario: { id: 'a', nome: 'Ana', papel: 'cliente' } }), '/api/minhas-notas': () => ok({ notas: [nota(160), nota(152, { saldoCentavos: 0, pagoCentavos: 19000, situacaoPagamento: 'pago' })], temMais: false }) };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => api[url]()));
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
const LISTA = '/cliente/notas/';
const texto = () => screen.getByRole('main').textContent!.replace(/\u00a0/g, ' ');
const filtrar = (valor: string) => fireEvent.change(screen.getByLabelText('Mostrar'), { target: { value: valor } });

test('lista: situação, total e o que falta só quando falta; cada filtro busca o seu, também vazio', async () => {
  api['/api/minhas-notas?situacao=pendente'] = () => ok({ notas: [], temMais: false });
  api['/api/minhas-notas?situacao=parcial'] = () => ok({ notas: [], temMais: false });
  api['/api/minhas-notas?situacao=pago'] = () => ok({ notas: [], temMais: false });
  abrir(<ListaDeMinhasNotas />, LISTA);
  const parcial = await screen.findByRole('link', { name: /Nota 0160/ });
  expect(parcial).toHaveAttribute('href', expect.stringMatching(/^\/cliente\/notas\/ver\/?\?id=n160$/));
  expect(parcial.textContent!.replace(/\u00a0/g, ' ')).toBe('Nota 0160Entrega quarta, 30/12Rua das Flores, 120Total R$ 190,00Falta R$ 40,00Parcial');
  const paga = screen.getByRole('link', { name: /Nota 0152/ });
  expect(paga).toHaveTextContent('Paga');
  expect(paga).not.toHaveTextContent('Falta');
  expect(screen.queryByRole('button', { name: 'Ver mais antigas' })).toBeNull();
  for (const [valor, vazia] of [['pendente', 'Nenhuma nota pendente.'], ['parcial', 'Nenhuma nota parcial.'], ['pago', 'Nenhuma nota paga.']]) {
    filtrar(valor);
    expect(await screen.findByText(vazia)).toBeInTheDocument();
    expect(texto()).toContain('Controle interno, sem valor fiscal');
  }
  expect(Object.keys(localStorage).filter((chave) => localStorage.getItem(chave)!.includes('Flores'))).toEqual([]);
});

test('sem nenhuma nota', async () => {
  api['/api/minhas-notas'] = () => ok({ notas: [], temMais: false });
  abrir(<ListaDeMinhasNotas />, LISTA);
  expect(await screen.findByText('Você ainda não tem nota. As notas aparecem aqui depois da entrega.')).toBeInTheDocument();
  expect(texto()).toContain('Controle interno, sem valor fiscal');
});

test('"Ver mais antigas" acrescenta embaixo, a partir da última; a falha aparece junto do botão, e a lista continua', async () => {
  api['/api/minhas-notas'] = () => ok({ notas: [nota(160), nota(152)], temMais: true });
  api['/api/minhas-notas?depoisDe=n152'] = () => Promise.reject(new TypeError('Failed to fetch'));
  abrir(<ListaDeMinhasNotas />, LISTA);
  const mais = await screen.findByRole('button', { name: 'Ver mais antigas' });
  fireEvent.click(mais);
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível buscar as mais antigas. Tente de novo.');
  expect(screen.getAllByRole('link', { name: /^Nota / })).toHaveLength(2);
  api['/api/minhas-notas?depoisDe=n152'] = () => ok({ notas: [nota(90)], temMais: false });
  fireEvent.click(mais);
  await waitFor(() => expect(screen.getAllByRole('link', { name: /^Nota / }).map((a) => a.textContent!.slice(0, 9))).toEqual(['Nota 0160', 'Nota 0152', 'Nota 0090']));
  expect(screen.queryByRole('button', { name: 'Ver mais antigas' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a nota inteira: valores, pedidos à parte, mudanças, cancelado, pagamentos e a foto no fim', async () => {
  api['/api/minhas-notas/n160'] = () => ok({ nota: ABERTA });
  abrir(<VerMinhaNota />, `${LISTA}ver/?id=n160`);
  await screen.findByRole('heading', { name: 'Nota 0160' });
  const tudo = texto();
  const emOrdem = [
    'Parcial', 'Nota 0160', 'Entrega quarta, 30/12', 'Rua das Flores, 120', 'TotalR$ 190,00', 'PagoR$ 150,00', 'FaltaR$ 40,00',
    'Pedido de 29/12, 14:10', 'Tomate italiano', 'Caixa: 2 × R$ 75,00', 'R$ 150,00', 'Você pediu 3. Ficou 2.', 'De 3 para 2. Motivo: Faltou na lavoura.', 'Jiló', 'Não atendido', 'Motivo: Não tem', 'Observação: Sem folha murcha',
    'Pedido de 29/12, 16:00', 'Feito por nossa equipe', 'Alface', 'Pedido de 29/12, 17:00', 'Cancelado', 'Motivo: Produto acabou.', 'Couve',
    'Pagamentos', 'R$ 100,00, Pix, 30/12', 'R$ 50,00, crédito, 30/12', 'R$ 40,00, cartão, 30/12', 'Estornado em 30/12. Motivo: O dinheiro não caiu.', 'Entregue em 30/12, 10:40', 'Controle interno, sem valor fiscal',
  ];
  let onde = 0;
  for (const parte of emOrdem) {
    const achou = tudo.indexOf(parte, onde);
    expect([parte, achou >= 0]).toEqual([parte, true]);
    onde = achou + parte.length;
  }
  const pagamentos = within(screen.getByRole('region', { name: 'Pagamentos' }));
  expect(pagamentos.getAllByRole('listitem').map((li) => li.querySelector('s') !== null)).toEqual([false, false, true]);
  expect(screen.getByRole('button', { name: /Foto da entrega/ })).toBeInTheDocument();
});

test('sem pagamento e paga: sem "Falta"; de outro ou inexistente, "Nota não encontrada."', async () => {
  api['/api/minhas-notas/n1'] = () => ok({ nota: { ...ABERTA, totalCentavos: 0, pagoCentavos: 0, saldoCentavos: 0, situacaoPagamento: 'pago', pagamentos: [] } });
  const { unmount } = abrir(<VerMinhaNota />, `${LISTA}ver/?id=n1`);
  expect(await screen.findByText('Nenhum pagamento ainda.')).toBeInTheDocument();
  expect(texto()).toContain('Paga');
  expect(texto()).not.toContain('Falta');
  unmount();
  api['/api/minhas-notas/n2'] = () => recusa(404, 'NOTA_NAO_ENCONTRADA', 'Nota não encontrada.');
  abrir(<VerMinhaNota />, `${LISTA}ver/?id=n2`);
  expect(await screen.findByText('Nota não encontrada.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ver notas' })).toHaveAttribute('href', expect.stringMatching(/^\/cliente\/notas\/?$/));
});

test('Início: "Ver notas" só com algo em aberto', async () => {
  api['/api/pedidos'] = () => ok({ pedidos: [] });
  api['/api/inicio'] = () => ok({ proximasEntregas: [], emAbertoCentavos: 79000, creditoCentavos: 0 });
  const { unmount } = abrir(<Inicio />, '/cliente/inicio/');
  expect(await screen.findByRole('link', { name: 'Ver notas' })).toHaveAttribute('href', expect.stringMatching(/^\/cliente\/notas\/?$/));
  unmount();
  api['/api/inicio'] = () => ok({ proximasEntregas: [], emAbertoCentavos: 0, creditoCentavos: 0 });
  abrir(<Inicio />, '/cliente/inicio/');
  expect(await screen.findByText('Nada em aberto.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Ver notas' })).toBeNull();
});

test('Pedido: "Ver a nota" só quando a API manda a nota', async () => {
  const pedido: Pedido = {
    id: 'p1', criadoEm: '2026-12-29T17:10:00.000Z', dataEntrega: '2026-12-30', endereco: 'Rua 1', notaNumero: 160, situacao: 'entregue', pelaEquipe: false, quantosItens: 1, totalCentavos: 7500, itensSemPreco: 0,
    observacao: null, versao: 1, outrosPedidos: [], podeAlterar: false, alterarAte: '2026-12-29T21:00:00.000Z', dataMudou: null, motivoCancelamento: null, notaId: 'n160', entregueEm: ABERTA.entregueEm, fotos: [], itens: [item({})],
  };
  api['/api/pedidos/p1'] = () => ok({ pedido });
  const { unmount } = abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  expect(await screen.findByRole('link', { name: 'Ver a nota' })).toHaveAttribute('href', expect.stringMatching(/^\/cliente\/notas\/ver\/?\?id=n160$/));
  unmount();
  api['/api/pedidos/p1'] = () => ok({ pedido: { ...pedido, situacao: 'cancelado', notaId: null, entregueEm: null } });
  abrir(<VerPedido />, '/cliente/pedidos/ver/?id=p1');
  await screen.findByRole('heading', { name: 'Nota 0160' });
  expect(screen.queryByRole('link', { name: 'Ver a nota' })).toBeNull();
});

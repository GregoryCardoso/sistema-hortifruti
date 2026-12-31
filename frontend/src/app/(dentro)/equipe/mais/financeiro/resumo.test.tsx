// @vitest-environment jsdom
// Resumo, A receber e A pagar, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import { FINANCEIRO } from '@/lib/catalogo';
import { MUDA_COM_FORNECEDOR } from '@/lib/cadastros';
import { envioDaColeta, MUDA_COM_LANCAMENTO as MUDA_COM_COLETA, MUDA_COM_PRECO_DA_COMPRA } from '@/lib/coleta';
import { envioDaEntrega, MUDA_COM_ENTREGA } from '@/lib/entregas';
import { MUDA_COM_LANCAMENTO } from '@/lib/lancamentos';
import { MUDA_COM_ITEM_RESOLVIDO } from '@/lib/pedidos';
import { envioDaPedra, MUDA_COM_VENDA } from '@/lib/pedra';
import { MUDA_COM_PAGAMENTO } from '@/lib/recebimentos';
import type { NumerosDoPeriodo, ResumoFinanceiro } from '@/types/api';
import ContasAPagar from './a-pagar/ContasAPagar';
import ClientesQueDevem from './a-receber/ClientesQueDevem';
import Resumo from './Resumo';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const RAIZ = '/equipe/mais/financeiro/';
const HOJE = '2026-12-30';
const numeros = (inicio: string, fim: string, resultadoCentavos: number): NumerosDoPeriodo => ({
  inicio, fim, notasCentavos: 200000, pedraCentavos: 50000, receitasCentavos: 1000, comprasCentavos: 90000, despesasCentavos: 30000, resultadoCentavos,
  entrouCentavos: 180000, saiuCentavos: 70000, movimentoCentavos: 110000,
});
const DEZEMBRO: ResumoFinanceiro = {
  hoje: HOJE, atual: numeros('2026-12-01', HOJE, 131000), anterior: numeros('2026-11-01', '2026-11-30', 99000), semDespesa: false, comprasSemPreco: 0, retiradas: [],
  aReceberCentavos: 45000, aPagarCentavos: 12000,
};
const NOVEMBRO: ResumoFinanceiro = { ...DEZEMBRO, atual: numeros('2026-11-01', '2026-11-30', 99000), anterior: numeros('2026-10-01', '2026-10-31', 88000) };

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });
const recusa = (code: string, message: string, field?: string) => resposta({ success: false, error: { code, message, field } }, 400);
let api: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  api = {
    '/api/sessao': () => ok({ usuario: { id: '1', nome: 'Tio', papel: 'admin' } }),
    '/api/financeiro/resumo': () => ok(DEZEMBRO),
    '/api/financeiro/resumo?mes=2026-11': () => ok(NOVEMBRO),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!api[url]) throw new TypeError(`sem rede: ${url}`);
    return api[url]();
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
function abrir(conteudo: React.ReactNode, endereco = '') {
  window.history.replaceState(null, '', RAIZ + endereco);
  return render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
}
// Sem a barra do fim, que o Next só põe no build.
const destino = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href')!.replace(/\/(?=$|\?)/, '');
const texto = () => screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ');
const seta = (nome: string) => screen.getByRole('button', { name: nome });
const digitar = (rotulo: string, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
const buscas = () => vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/resumo'));

test('abre no mês de hoje, com os números, o período anterior e os links com valor', async () => {
  abrir(<Resumo />);
  await screen.findByRole('heading', { name: 'Resultado' });
  expect(texto()).toContain('ResultadoR$ 1.310,00De 01/11 a 30/11R$ 990,00Notas entreguesR$ 2.000,00Vendas na pedraR$ 500,00Outras receitasR$ 10,00Compras da coletaR$ 900,00DespesasR$ 300,00');
  expect(texto()).toContain('CaixaEntrouR$ 1.800,00SaiuR$ 700,00MovimentoR$ 1.100,00');
  expect(texto()).toContain('Dezembro de 2026');
  expect(texto()).not.toMatch(/Nenhuma despesa|sem preço|Retiradas/);
  expect(destino(/^A receber/)).toBe(`${RAIZ}a-receber`);
  expect(texto()).toMatch(/A receber R\$ 450,00A pagar R\$ 120,00Lançamentos/);
  expect(destino('Lançar')).toBe(`${RAIZ}lancar`);
  // No mês de hoje, a seta não anda.
  expect(seta('Mês seguinte')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(seta('Mês seguinte'));
  expect(window.location.search).toBe('');
});

test('trocar de mês muda o endereço, e resposta atrasada nunca aparece com o nome de outro mês', async () => {
  let soltar: (atrasada: Response) => void = () => {};
  api['/api/financeiro/resumo?mes=2026-11'] = () => new Promise((resolve) => (soltar = resolve));
  api['/api/financeiro/resumo?mes=2026-10'] = () => ok({ ...DEZEMBRO, atual: numeros('2026-10-01', '2026-10-31', 88000), anterior: numeros('2026-09-01', '2026-09-30', 77000) });
  abrir(<Resumo />);
  await screen.findByRole('heading', { name: 'Resultado' });
  fireEvent.click(seta('Mês anterior'));
  expect(window.location.search).toBe('?mes=2026-11');
  expect(texto()).toContain('Novembro de 2026');
  expect(texto()).not.toContain('1.310,00');
  // O que não muda com o período continua à vista.
  expect(texto()).toContain('A receber R$ 450,00');
  fireEvent.click(seta('Mês anterior'));
  await screen.findAllByText('De 01/09 a 30/09');
  await act(async () => soltar(ok(NOVEMBRO)));
  expect(texto()).toContain('Outubro de 2026');
  expect(texto()).toContain('ResultadoR$ 880,00');
});

test('Recebido, Mais vendidos e Exportar abrem no período à vista, com o mês sempre escrito', async () => {
  const RECEBIDO = `${RAIZ}recebido?`;
  const enderecos = () => ['Recebido por pessoa', 'Mais vendidos', 'Exportar mês'].map(destino);
  const esperados = (busca: string, mes: string) => [RECEBIDO + busca, `${RAIZ}mais-vendidos?${busca}`, `${RAIZ}exportar?mes=${mes}`];
  api['/api/financeiro/resumo?periodo=hoje'] = () => ok({ ...DEZEMBRO, atual: numeros(HOJE, HOJE, 100) });
  abrir(<Resumo />);
  await screen.findByRole('heading', { name: 'Resultado' });
  expect(enderecos()).toEqual(esperados('mes=2026-12', '2026-12'));
  fireEvent.click(seta('Mês anterior'));
  expect(enderecos()).toEqual(esperados('mes=2026-11', '2026-11'));
  digitar('Período', 'hoje');
  expect(enderecos()).toEqual(esperados('periodo=hoje', '2026-12'));
  await screen.findByRole('heading', { name: 'Resultado' });
  digitar('Período', 'datas');
  expect(enderecos()).toEqual(esperados(`inicio=${HOJE}&fim=${HOJE}`, '2026-12'));
});

test('semana, e o ano aparece quando não é o de hoje', async () => {
  api['/api/financeiro/resumo?periodo=semana'] = () => ok({ ...DEZEMBRO, hoje: '2027-01-01', atual: numeros('2026-12-28', '2027-01-01', 100), anterior: numeros('2026-12-21', '2026-12-25', 100) });
  abrir(<Resumo />, '?periodo=semana');
  await screen.findByRole('heading', { name: 'Resultado' });
  expect(screen.getByLabelText('Período')).toHaveValue('semana');
  expect(texto()).toContain('De 28/12/2026 a 01/01/2027');
  expect(texto()).toContain('De 21/12/2026 a 25/12/2026');
});

test('prejuízo com palavra e sinal, avisos, link para os preços e retiradas', async () => {
  api['/api/financeiro/resumo'] = () =>
    ok({ ...DEZEMBRO, atual: { ...DEZEMBRO.atual, resultadoCentavos: -30000, movimentoCentavos: -500 }, semDespesa: true, comprasSemPreco: 3, retiradas: [{ id: 's1', nome: 'Tia', valorCentavos: 70000 }] });
  abrir(<Resumo />);
  await screen.findByRole('heading', { name: 'Resultado' });
  expect(texto()).toContain('Prejuízo −R$ 300,00');
  expect(texto()).toContain('Negativo −R$ 5,00');
  expect(texto()).toContain('Nenhuma despesa lançada neste período. O resultado pode estar maior do que o real.3 lançamentos da coleta sem preço ficaram fora.');
  expect(destino('Pôr preços')).toBe('/equipe/coleta/precos');
  expect(texto()).toContain('RetiradasTiaR$ 700,00');
});

test('escolher datas: só busca ao tocar em Ver, confere os campos e mostra a recusa no campo certo', async () => {
  api['/api/financeiro/resumo?inicio=2026-12-01&fim=2026-12-30'] = () => ok(DEZEMBRO);
  api['/api/financeiro/resumo?inicio=2024-01-01&fim=2026-12-30'] = () => recusa('PERIODO_LONGO', 'Escolha até um ano.', 'fim');
  abrir(<Resumo />);
  await screen.findByRole('heading', { name: 'Resultado' });
  digitar('Período', 'datas');
  expect(screen.getByLabelText('Do dia')).toHaveValue('2026-12-01');
  await waitFor(() => expect(texto()).toContain('De 01/12/2026 a 30/12/2026'));
  const antes = buscas().length;
  digitar('Do dia', '2026-12-31');
  fireEvent.click(seta('Ver'));
  expect(screen.getByLabelText('Até o dia')).toHaveAccessibleDescription('O fim não pode ser antes do início.');
  digitar('Do dia', '');
  expect(screen.getByLabelText('Do dia')).toHaveAccessibleDescription('Escolha a data.');
  expect(buscas()).toHaveLength(antes);
  digitar('Do dia', '2024-01-01');
  fireEvent.click(seta('Ver'));
  await waitFor(() => expect(screen.getByLabelText('Até o dia')).toHaveAccessibleDescription('Escolha até um ano.'));
  expect(screen.queryByRole('heading', { name: 'Resultado' })).toBeNull();
  // A recusa some quando a data muda.
  digitar('Do dia', '2026-12-01');
  expect(screen.getByLabelText('Até o dia')).not.toHaveAccessibleDescription();
});

test('mês futuro no endereço: a recusa aparece e as setas continuam', async () => {
  api['/api/financeiro/resumo?mes=2030-01'] = () => recusa('DATA_INVALIDA', 'Escolha até hoje.', 'mes');
  abrir(<Resumo />, '?mes=2030-01');
  expect(await screen.findByText('Escolha até hoje.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Lançamentos' })).toBeInTheDocument();
  expect(seta('Mês anterior')).toBeEnabled();
});

test('sem internet, os links e o período continuam, sem valor nenhum', async () => {
  delete api['/api/financeiro/resumo'];
  abrir(<Resumo />);
  expect(await screen.findByRole('button', { name: /Tentar/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'A receber' })).toBeInTheDocument();
  expect(texto()).not.toContain('R$');
});

test('o Voltar de A pagar leva ao mês em que o Resumo estava', async () => {
  api['/api/financeiro/a-pagar'] = () => ok({ hoje: HOJE, totalCentavos: 0, despesas: [], fornecedores: [] });
  const { rerender } = abrir(<Resumo />, '?mes=2026-11');
  await screen.findByRole('heading', { name: 'Resultado' });
  window.history.replaceState(null, '', `${RAIZ}a-pagar/`);
  rerender(<Area><ContasAPagar /></Area>);
  expect(await screen.findByText('Nada a pagar.')).toBeInTheDocument();
  expect(destino('Voltar')).toBe('/equipe/mais/financeiro?mes=2026-11');
});

test('A receber: total, crédito sem descontar, cliente desativado, notas e Receber', async () => {
  api['/api/financeiro/a-receber'] = () =>
    ok({
      totalCentavos: 45000, creditoCentavos: 6000,
      clientes: [
        { id: 'c1', nome: 'Loja da Ana', ativo: false, saldoCentavos: 40000, creditoCentavos: 6000, notas: [{ id: 'n1', numero: 12, dataEntrega: '2026-11-20', saldoCentavos: 40000 }] },
        { id: 'c2', nome: 'Bar do Zé', ativo: true, saldoCentavos: 5000, creditoCentavos: 0, notas: [{ id: 'n2', numero: 15, dataEntrega: '2026-12-20', saldoCentavos: 5000 }] },
      ],
    });
  abrir(<ClientesQueDevem />, 'a-receber/');
  await screen.findByRole('heading', { name: 'Loja da Ana' });
  expect(texto()).toContain('Total a receberR$ 450,00Crédito dos clientesR$ 60,00O crédito não está descontado do total.');
  expect(texto()).toContain('Loja da AnaCliente desativadoR$ 400,00Crédito R$ 60,00Nota 0012, 20/11/2026 R$ 400,00Receber');
  expect(texto()).toContain('Bar do ZéR$ 50,00Nota 0015');
  expect(destino(/^Nota 0012/)).toBe('/equipe/notas/ver?id=n1');
  expect(destino('Receber de Bar do Zé')).toMatch(/^\/equipe\/receber\/cliente\?.*c2$/);
  cleanup();
  api['/api/financeiro/a-receber'] = () => ok({ totalCentavos: 0, creditoCentavos: 0, clientes: [] });
  abrir(<ClientesQueDevem />, 'a-receber/');
  expect(await screen.findByText('Ninguém está devendo.')).toBeInTheDocument();
});

test('A pagar: despesas com Marcar como paga e fornecedores com o que falta, "até agora" sem preço', async () => {
  api['/api/financeiro/a-pagar'] = () =>
    ok({
      hoje: HOJE, totalCentavos: 21000,
      despesas: [{ id: 'l1', tipo: 'despesa', categoria: 'Combustível', descricao: 'Caminhão', valorCentavos: 12000, data: '2026-12-10', pagoEm: null, metodo: null, socio: null, temComprovante: false, criadoPor: 'Tio', criadoEm: '2026-12-10T12:00:00.000Z', pagoPor: null, anulacao: null }],
      fornecedores: [{ id: 'f1', nome: 'Sítio Alegre', faltaPagarCentavos: 9000, semPreco: 2 }],
    });
  abrir(<ContasAPagar />, 'a-pagar/');
  await screen.findByRole('heading', { name: 'Despesas' });
  expect(texto()).toContain('Total a pagarR$ 210,00DespesasCombustívelR$ 120,0010/12/2026CaminhãoMarcar como pagaFornecedoresSítio AlegreFalta pagar, até agora, R$ 90,002 lançamentos sem preço');
  expect(destino(/^Marcar como paga/)).toBe(`${RAIZ}lancamento?id=l1`);
  expect(destino(/Sítio Alegre/)).toBe('/equipe/mais/fornecedores/ver?id=f1');
});

test('toda gravação que mexe em dinheiro esquece o Financeiro, também a que sai pela fila', async () => {
  for (const muda of [MUDA_COM_LANCAMENTO, MUDA_COM_FORNECEDOR, MUDA_COM_PRECO_DA_COMPRA, MUDA_COM_COLETA, MUDA_COM_PAGAMENTO, MUDA_COM_VENDA, MUDA_COM_ENTREGA, MUDA_COM_ITEM_RESOLVIDO]) {
    expect(muda).toContainEqual(FINANCEIRO);
  }
  for (const envio of [envioDaColeta, envioDaPedra, envioDaEntrega]) {
    const client = new QueryClient();
    client.setQueryData([...FINANCEIRO, 'resumo', ''], DEZEMBRO);
    // Sem rede: a lista da própria fila falha, e o Financeiro é esquecido assim mesmo.
    await envio.depois(client, '1').catch(() => {});
    expect(client.getQueryData([...FINANCEIRO, 'resumo', ''])).toBeUndefined();
  }
});

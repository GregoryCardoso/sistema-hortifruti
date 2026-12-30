// 1.11a: a lista depois de salvar, quando a busca seguinte não chega. O que a tela mostra tem de ser o que o servidor mostraria.
import { expect, test } from 'vitest';
import { comSalvos, lancamentosDe, trocarNaLista } from './compras';
import type { Compras, LancamentoComPreco } from '@/types/api';

const lancamento = (id: string, precoCentavos: number | null, dados: Partial<LancamentoComPreco> = {}): LancamentoComPreco => ({
  id, nome: 'Tomate', unidade: 'Kg', conteudo: null, quantidade: 0.335, lancadoEm: '2026-12-28T10:00:00.000Z', lancadoPor: 'Rui', precoCentavos, daEncomenda: false, anteriorCentavos: null,
  totalCentavos: precoCentavos === null ? null : 0, ...dados,
});
const lista = (data: string | null, porFornecedor: Record<string, LancamentoComPreco[]>, dados: Partial<Compras> = {}): Compras => ({
  hoje: '2026-12-28', data, semPreco: 9, temMais: false,
  fornecedores: Object.entries(porFornecedor).map(([nome, lancamentos]) => ({ id: nome, nome, totalCentavos: 0, semPreco: 0, lancamentos })), ...dados,
});
const enviado = (lancamentoId: string, precoCentavos: number) => ({ lancamentoId, precoCentavos });

test('em "Sem preço": quem ganhou preço sai, também com zero; o fornecedor vazio sai; a conta de todos os dias diminui', () => {
  const antes = lista(null, { João: [lancamento('a', null), lancamento('b', null)], Maria: [lancamento('c', null)] });
  const copia = structuredClone(antes);
  const depois = comSalvos(antes, [enviado('a', 0), enviado('c', 150)]);
  expect(depois.fornecedores.map((f) => [f.nome, f.lancamentos.map((l) => l.id)])).toEqual([['João', ['b']]]);
  expect(depois.semPreco).toBe(7);
  // A lista da memória não é alterada no lugar.
  expect(antes).toEqual(copia);
});

test('em um dia: preço novo, total arredondado, o anterior e a etiqueta; repetir o igual não muda nada; os outros são os mesmos', () => {
  const antes = lista('2026-12-28', { João: [lancamento('a', null), lancamento('b', 3800, { daEncomenda: true, anteriorCentavos: 100 }), lancamento('c', 3800, { daEncomenda: true }), lancamento('d', null)] });
  const depois = comSalvos(antes, [enviado('a', 150), enviado('b', 4200), enviado('c', 3800), enviado('de outro dia', 1)]);
  const [a, b, c, d] = lancamentosDe(depois);
  expect(a).toEqual({ ...lancamentosDe(antes)[0], precoCentavos: 150, totalCentavos: 50, anteriorCentavos: null });
  expect(b).toMatchObject({ precoCentavos: 4200, totalCentavos: 1407, anteriorCentavos: 3800, daEncomenda: false });
  expect([c, d]).toEqual(lancamentosDe(antes).slice(2));
  expect(depois.semPreco).toBe(8);
});

test('depois de um conflito: entra o que há agora, o anulado sai, e só quem ganhou preço muda a conta', () => {
  const antes = lista('2026-12-28', { João: [lancamento('a', null), lancamento('b', 100), lancamento('c', null)] });
  const agora = new Map([['a', lancamento('a', null)], ['b', lancamento('b', 200)]]);
  const depois = trocarNaLista(antes, [enviado('a', 1), enviado('b', 1), enviado('c', 1)], agora);
  expect(lancamentosDe(depois).map((l) => [l.id, l.precoCentavos])).toEqual([['a', null], ['b', 200]]);
  // O anulado `c` deixou de faltar.
  expect(depois.semPreco).toBe(8);
});

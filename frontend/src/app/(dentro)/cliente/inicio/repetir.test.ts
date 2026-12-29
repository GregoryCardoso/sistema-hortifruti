import { expect, test } from 'vitest';
import type { ItemDoPedido, OpcoesDeEntrega, Pedido, ProdutoDoCatalogo } from '@/types/api';
import { montarRepeticao } from './repetir';

const item = (produtoUnidadeId: string | null, nome: string, unidade: string, quantidade = 1) => ({ produtoUnidadeId, nome, unidade, quantidade }) as ItemDoPedido;
const pedido = (...itens: ItemDoPedido[]) => ({ endereco: 'Rua 1', itens }) as Pedido;
const produto = (nome: string, unidades: [string, string][], disponivel = true) =>
  ({ nome, disponivel, unidades: unidades.map(([produtoUnidadeId, u]) => ({ produtoUnidadeId, nome: u })) }) as ProdutoDoCatalogo;
const opcoes = (...descricoes: string[]) => ({ datas: [], enderecos: descricoes.map((descricao, i) => ({ id: `e${i}`, descricao, referencia: null })) }) as OpcoesDeEntrega;
const CATALOGO = [produto('Tomate', [['kg', 'Quilo']]), produto('Batata lavada', [['ba', 'Saco']], false)];

test('nome e unidade são os de hoje, a quantidade é a mesma, e o endereço só vem se ainda está ativo', () => {
  const ultimo = pedido(item('kg', 'Tomatinho', 'Kg', 2.5));
  expect(montarRepeticao(ultimo, CATALOGO, opcoes('Rua 9', 'Rua 1'))).toEqual({
    itens: [{ produtoUnidadeId: 'kg', quantidade: 2.5, nome: 'Tomate', unidade: 'Quilo' }], enderecoId: 'e1', fora: null,
  });
  expect(montarRepeticao(ultimo, CATALOGO, opcoes('Rua 9')).enderecoId).toBeNull();
});

test('dois do mesmo produto e unidade viram um só, somado com 3 casas e até o máximo da unidade', () => {
  const catalogo = [produto('Tomate', [['kg', 'Kg'], ['cx', 'Caixa']])];
  catalogo[0].unidades[0].aceitaFracao = true;
  const quantidades = (...itens: ItemDoPedido[]) => montarRepeticao(pedido(...itens), catalogo, opcoes()).itens.map((i) => [i.produtoUnidadeId, i.quantidade]);
  const repetido = montarRepeticao(pedido(item('kg', 'Tomate', 'Kg', 0.1), item('kg', 'Tomate', 'Kg', 0.2), item(null, 'gilo', 'Kg')), catalogo, opcoes());
  expect(repetido).toMatchObject({ itens: [{ produtoUnidadeId: 'kg', quantidade: 0.3, nome: 'Tomate', unidade: 'Kg' }], fora: 'Ficaram de fora: gilo.' });
  expect(quantidades(item('cx', 'Tomate', 'Caixa', 2), item('kg', 'Tomate', 'Kg', 1), item('cx', 'Tomate', 'Caixa', 3))).toEqual([['cx', 5], ['kg', 1]]);
  expect(quantidades(item('kg', 'x', 'Kg', 99999), item('kg', 'x', 'Kg', 5), item('cx', 'x', 'Caixa', 99999), item('cx', 'x', 'Caixa', 5))).toEqual([['kg', 99999.999], ['cx', 99999]]);
});

test('o que ficou de fora: em falta, fora do catálogo, escrito à mão e outra unidade do que entrou', () => {
  const fora = (...itens: ItemDoPedido[]) => montarRepeticao(pedido(...itens), CATALOGO, opcoes()).fora;
  expect(fora(item('ba', 'Batata lavada', 'Saco'))).toBe('Ficaram de fora: Batata lavada.');
  expect(fora(item('ba', 'Batata lavada', 'Saco'), item('sumiu', 'Rúcula', 'Molho'), item(null, 'Caqui', 'Caixa'))).toBe('Ficaram de fora: Batata lavada, Rúcula e Caqui.');
  expect(fora(item('kg', 'Tomate', 'Kg'), item('cx', 'Tomate', 'Caixa'))).toBe('Ficaram de fora: Tomate (Caixa).');
  expect(fora(item('x', 'Alface', 'Molho'), item('y', 'Alface', 'Caixa'))).toBe('Ficaram de fora: Alface.');
});

test('repete a quantidade final, e o removido fica de fora', () => {
  const catalogo = [produto('Tomate', [['kg', 'Kg'], ['cx', 'Caixa']])];
  const ajustado = { ...item('kg', 'Tomate', 'Kg', 5), quantidadePedida: 10 };
  expect(montarRepeticao(pedido(ajustado, item('cx', 'Tomate', 'Caixa', 0)), catalogo, opcoes())).toMatchObject({
    itens: [{ produtoUnidadeId: 'kg', quantidade: 5 }], fora: 'Ficaram de fora: Tomate (Caixa).',
  });
});

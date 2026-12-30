const { compare } = new Intl.Collator('pt-BR', { numeric: true });

const MOSTRAR = 2;

// Ordem alfabética do português: "Água" fica no A.
const porNome = (a, b) => compare(a.nome, b.nome);
const porNomeEUnidade = (a, b) => porNome(a, b) || compare(a.unidade, b.unidade);
const porFornecedor = (a, b) => compare(a.fornecedor, b.fornecedor);
const porDescricao = (a, b) => compare(a.descricao, b.descricao);
// Notas de um dia: por cliente, endereço e número, com as canceladas no fim.
const porEntrega = (a, b) =>
  Number(a.status === 'cancelada') - Number(b.status === 'cancelada') || compare(a.cliente, b.cliente) || compare(a.endereco, b.endereco) || a.numero - b.numero;

// Para mensagens de erro: "X", "X e Y" ou "X, Y e mais 3 produtos".
function juntarNomes(nomes) {
  const ordenados = [...nomes].sort(compare);
  const [primeiros, resto] = [ordenados.slice(0, MOSTRAR), ordenados.length - MOSTRAR];
  if (resto <= 0) return primeiros.join(' e ');
  return `${primeiros.join(', ')} e mais ${resto} ${resto === 1 ? 'produto' : 'produtos'}`;
}

module.exports = { juntarNomes, porDescricao, porEntrega, porFornecedor, porNome, porNomeEUnidade };

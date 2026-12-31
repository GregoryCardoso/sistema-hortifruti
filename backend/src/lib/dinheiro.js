const REAIS = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

// Para mensagens de erro: 7500 vira "R$ 75,00".
const reais = (centavos) => `R$ ${REAIS.format(centavos / 100)}`;

// Em centavos, igual ao `round(quantidade * preco_unitario, 2)` do banco. Milésimos inteiros: 1,005 × 1,00 dá 1,01.
const subtotal = (quantidade, precoCentavos) => Math.round((Math.round(quantidade * 1000) * precoCentavos) / 1000);

module.exports = { reais, subtotal };

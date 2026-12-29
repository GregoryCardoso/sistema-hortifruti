const REAIS = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 });

// Para mensagens de erro: 7500 vira "R$ 75,00".
const reais = (centavos) => `R$ ${REAIS.format(centavos / 100)}`;

module.exports = { reais };

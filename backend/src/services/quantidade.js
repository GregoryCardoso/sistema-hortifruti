const { ValidationError } = require('../errors/AppError');
const { juntarNomes } = require('../lib/ordem');

// RN57: só a unidade marcada (Kg) aceita quantidade quebrada. As casas e o máximo são conferidos no validarCorpo.
// Cada item: { nome, unidade, aceitaFracao, quantidade }. `field` é o campo da API com as quantidades.
function conferirQuantidades(itens, field = 'itens') {
  const quebrados = itens.filter(({ aceitaFracao, quantidade }) => !aceitaFracao && !Number.isInteger(quantidade));
  if (quebrados.length === 0) return;
  const nomes = juntarNomes(quebrados.map(({ nome, unidade }) => `${nome} (${unidade})`));
  throw new ValidationError('QUANTIDADE_INTEIRA', `Use número inteiro em: ${nomes}.`, { field });
}

module.exports = { conferirQuantidades };

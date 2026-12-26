const { ValidationError } = require('../errors/AppError');

// Única porta de entrada de telefone. Devolve só dígitos, com DDD e sem 55, como o banco guarda.
function normalizarTelefone(texto) {
  let digitos = String(texto).replace(/[\s().+-]/g, '');
  // Com 10 ou 11 dígitos, 55 é o DDD de Santa Maria (RS).
  if (/^55\d{10,11}$/.test(digitos)) digitos = digitos.slice(2);
  if (/^0\d{10,11}$/.test(digitos)) digitos = digitos.slice(1);
  // Celular antigo, sem o nono dígito.
  if (/^\d{2}[6-9]\d{7}$/.test(digitos)) digitos = `${digitos.slice(0, 2)}9${digitos.slice(2)}`;
  if (!/^[1-9]\d(9\d{8}|[2-5]\d{7})$/.test(digitos)) {
    throw new ValidationError('TELEFONE_INVALIDO', 'Digite o telefone com DDD.', { field: 'telefone' });
  }
  return digitos;
}

module.exports = { normalizarTelefone };

const { invalido } = require('./notaService');

const TRINTA_DIAS = 30 * 24 * 60 * 60;

// A hora em que a pessoa tocou em salvar, pelo relógio da API: o do celular pode estar errado, e só a diferença conta.
function horaDoToque(agora, haSegundos) {
  if (haSegundos < 0 || haSegundos > TRINTA_DIAS) throw invalido('haSegundos');
  return new Date(agora.getTime() - haSegundos * 1000);
}

module.exports = { horaDoToque };

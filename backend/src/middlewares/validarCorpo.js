const { ValidationError } = require('../errors/AppError');

const COM_ERRO = 'Os dados enviados estão com erro.';
// O que cabe em numeric(10,3), com folga: até 99999,999.
const QUANTIDADE_MAXIMA = 99999.999;
const ehQuantidade = (valor) => typeof valor === 'number' && valor > 0 && valor <= QUANTIDADE_MAXIMA && Math.round(valor * 1000) / 1000 === valor;
const TIPOS = {
  texto: (valor) => typeof valor === 'string',
  booleano: (valor) => typeof valor === 'boolean',
  textos: (valor) => Array.isArray(valor) && valor.every((texto) => typeof texto === 'string'),
  inteiro: (valor) => Number.isSafeInteger(valor),
  // Maior que zero, com até 3 casas. Se a unidade aceita quebrada, quem confere é o service (RN57).
  quantidade: ehQuantidade,
  // Zero é remover (RN07).
  quantidadeOuZero: (valor) => valor === 0 || ehQuantidade(valor),
};
const ehObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);

// `lista` é o nome da lista em que o objeto está. O erro de dentro dela usa esse nome.
function conferir(corpo, { campos, opcionais = [], tipos = {} }, lista) {
  const conhecidos = [...campos, ...opcionais];
  if (!ehObjeto(corpo)) throw new ValidationError('CAMPO_INVALIDO', COM_ERRO, { field: lista });
  if (Object.keys(corpo).some((campo) => !conhecidos.includes(campo))) {
    throw new ValidationError('CAMPO_DESCONHECIDO', COM_ERRO, { field: lista });
  }
  for (const campo of conhecidos) {
    const valor = corpo[campo];
    const field = lista ?? campo;
    const falta = valor === undefined || valor === '';
    if (falta && campos.includes(campo)) throw new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field });
    if (valor === undefined) continue;
    const tipo = tipos[campo] ?? 'texto';
    const certo = typeof tipo === 'string' ? TIPOS[tipo](valor) : Array.isArray(valor);
    if (!certo) throw new ValidationError('CAMPO_INVALIDO', COM_ERRO, { field });
    if (typeof tipo === 'object') for (const item of valor) conferir(item, tipo, field);
  }
}

// Confere só o formato. As regras ficam nos services. Sem campo nenhum, a rota não recebe corpo.
// `tipos` diz o que não é texto: 'booleano', 'textos' (uma lista), 'inteiro', 'quantidade', 'quantidadeOuZero' ou, para lista de objetos, { campos, opcionais, tipos } de cada item.
function validarCorpo(campos, { opcionais = [], tipos = {} } = {}) {
  const semCampos = campos.length + opcionais.length === 0;
  return (req, res, next) => {
    conferir(req.body ?? (semCampos ? {} : undefined), { campos, opcionais, tipos });
    next();
  };
}

// O mesmo para os filtros do endereço (`?data=...`), todos opcionais e em texto. Repetido vem como lista e é recusado.
function validarConsulta(opcionais) {
  return (req, res, next) => {
    conferir(req.query, { campos: [], opcionais });
    next();
  };
}

module.exports = { validarConsulta, validarCorpo };

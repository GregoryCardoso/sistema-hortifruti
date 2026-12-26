const { ValidationError } = require('../errors/AppError');

const COM_ERRO = 'Os dados enviados estão com erro.';
const TIPOS = {
  texto: (valor) => typeof valor === 'string',
  booleano: (valor) => typeof valor === 'boolean',
  inteiro: (valor) => Number.isSafeInteger(valor),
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
// `tipos` diz o que não é texto: 'booleano', 'inteiro' ou, para lista de objetos, { campos, opcionais, tipos } de cada item.
function validarCorpo(campos, { opcionais = [], tipos = {} } = {}) {
  const semCampos = campos.length + opcionais.length === 0;
  return (req, res, next) => {
    conferir(req.body ?? (semCampos ? {} : undefined), { campos, opcionais, tipos });
    next();
  };
}

module.exports = { validarCorpo };

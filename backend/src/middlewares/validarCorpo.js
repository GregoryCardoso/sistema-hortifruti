const { ValidationError } = require('../errors/AppError');

const COM_ERRO = 'Os dados enviados estão com erro.';

// Confere só o formato: todos os campos são texto. As regras ficam nos services.
// Sem campo nenhum, a rota não recebe corpo.
function validarCorpo(campos, { opcionais = [] } = {}) {
  const conhecidos = [...campos, ...opcionais];
  return (req, res, next) => {
    const corpo = req.body ?? (conhecidos.length === 0 ? {} : undefined);
    if (typeof corpo !== 'object' || Array.isArray(corpo)) throw new ValidationError('CAMPO_INVALIDO', COM_ERRO);
    if (Object.keys(corpo).some((campo) => !conhecidos.includes(campo))) {
      throw new ValidationError('CAMPO_DESCONHECIDO', COM_ERRO);
    }
    for (const field of conhecidos) {
      const valor = corpo[field];
      const falta = valor === undefined || valor === '';
      if (falta && campos.includes(field)) throw new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field });
      if (valor !== undefined && typeof valor !== 'string') throw new ValidationError('CAMPO_INVALIDO', COM_ERRO, { field });
    }
    next();
  };
}

module.exports = { validarCorpo };

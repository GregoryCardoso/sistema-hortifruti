const { AppError, NotFoundError } = require('../errors/AppError');

const LIBRARY_ERRORS = {
  413: { code: 'CORPO_GRANDE_DEMAIS', message: 'O envio é grande demais.' },
  415: { code: 'TIPO_NAO_SUPORTADO', message: 'Tipo de envio não aceito.' },
};

function notFoundHandler(req, res, next) {
  next(new NotFoundError('ROTA_NAO_ENCONTRADA', 'Endereço não encontrado.'));
}

// Só a mensagem de AppError é confiável. A de biblioteca pode trazer caminho do disco ou SQL e vira texto fixo.
function describeError(err) {
  if (err instanceof AppError) {
    const error = { code: err.code, message: err.message };
    if (err.field !== undefined) error.field = err.field;
    return { status: err.status, error };
  }

  if (err && err.type === 'entity.parse.failed') {
    return { status: 400, error: { code: 'JSON_INVALIDO', message: 'Os dados enviados estão com erro.' } };
  }

  const status = err && err.status;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    const error = LIBRARY_ERRORS[status] || {
      code: 'REQUISICAO_INVALIDA',
      message: 'Não foi possível entender o pedido enviado.',
    };
    return { status, error };
  }

  return { status: 500, error: { code: 'ERRO_INTERNO', message: 'Algo deu errado. Tente de novo.' } };
}

// Recusa prevista, como SISTEMA_OCUPADO, vem em rajada e não é defeito: basta uma linha. O resto vai com a pilha.
function registrar(err, status) {
  const prevista = err instanceof AppError && status !== 500 && err.cause === undefined;
  console.error(prevista ? `${err.code}: ${err.message}` : err);
}

// O Express reconhece o tratamento de erros pelos quatro parâmetros.
function errorHandler(err, req, res, next) {
  const { status, error } = describeError(err);
  if (status >= 500) registrar(err, status);
  if (res.headersSent) return next(err);
  if (err instanceof AppError && err.retryAfter !== undefined) res.set('Retry-After', String(err.retryAfter));
  return res.status(status).json({ success: false, error });
}

module.exports = { errorHandler, notFoundHandler };

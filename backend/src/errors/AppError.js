// Erro previsto pelo sistema. É o único cuja mensagem vai para a tela, então ela deve estar pronta para o usuário.
class AppError extends Error {
  // `field` é o campo da API com problema. `cause` é o erro original e só aparece no log.
  // `retryAfter`, em segundos, vai no cabeçalho Retry-After.
  constructor(status, code, message, { field, cause, retryAfter } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    if (field !== undefined) this.field = field;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

class ValidationError extends AppError {
  constructor(code, message, options) {
    super(400, code, message, options);
  }
}

class NotFoundError extends AppError {
  constructor(code, message, options) {
    super(404, code, message, options);
  }
}

class ConflictError extends AppError {
  constructor(code, message, options) {
    super(409, code, message, options);
  }
}

// As duas respostas de quem não pode, iguais na rota e dentro da transação.
const semSessao = () => new AppError(401, 'SEM_SESSAO', 'Entre de novo para continuar.');
const semPermissao = () => new AppError(403, 'SEM_PERMISSAO', 'Você não tem permissão para fazer isso.');

module.exports = { AppError, ValidationError, NotFoundError, ConflictError, semPermissao, semSessao };

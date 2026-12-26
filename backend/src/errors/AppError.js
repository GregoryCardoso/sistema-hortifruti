// Erro previsto pelo sistema. É o único cuja mensagem vai para a tela, então ela deve estar pronta para o usuário.
class AppError extends Error {
  // `field` é o campo da API com problema. `cause` é o erro original e só aparece no log.
  constructor(status, code, message, { field, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    if (field !== undefined) this.field = field;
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

module.exports = { AppError, ValidationError, NotFoundError, ConflictError };

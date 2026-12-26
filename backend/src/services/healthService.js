const healthModel = require('../models/healthModel');
const { AppError } = require('../errors/AppError');

async function checkHealth(db, { now }) {
  try {
    await healthModel.ping(db);
  } catch (cause) {
    throw new AppError(503, 'BANCO_INDISPONIVEL', 'O sistema está fora do ar. Tente de novo em instantes.', { cause });
  }
  return { status: 'ok', banco: 'ok', horario: now().toISOString() };
}

module.exports = { checkHealth };

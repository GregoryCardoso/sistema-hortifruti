const env = require('../backend/src/config/env');
const { migrarBanco } = require('../backend/src/config/migrar');

// O playwright.config.js já definiu NODE_ENV e PGDATABASE: aqui o banco é sempre o pedidos_teste.
module.exports = async function globalSetup() {
  await migrarBanco(env.db);
};

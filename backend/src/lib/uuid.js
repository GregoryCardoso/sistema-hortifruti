const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const ehUuid = (texto) => typeof texto === 'string' && UUID.test(texto);

module.exports = { ehUuid };

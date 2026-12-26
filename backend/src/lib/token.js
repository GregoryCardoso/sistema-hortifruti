const { createHash, randomBytes } = require('crypto');

const gerarToken = () => randomBytes(32).toString('base64url');

// O banco guarda só o hash. O token é aleatório e longo, então não precisa de sal.
const hashDoToken = (token) => createHash('sha256').update(token).digest('hex');

module.exports = { gerarToken, hashDoToken };

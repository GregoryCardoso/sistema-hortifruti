// RN65: o papel de quem entra pelo cadastro do fornecedor. Sozinha de propósito: o PostgreSQL não deixa usar um valor novo de tipo
// antes do `commit`, e cada migração tem o seu. Nunca juntar com a v023, que já o usa.
// `if not exists` porque valor de tipo não se remove: os testes que voltam o banco à mão aplicam esta de novo.
const sql = String.raw`
alter type papel add value if not exists 'fornecedor';
`;

module.exports = { version: 22, name: 'papel_fornecedor', sql };

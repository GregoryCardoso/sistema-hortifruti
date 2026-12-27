const { compare } = new Intl.Collator('pt-BR', { numeric: true });

// Ordem alfabética do português: "Água" fica no A.
const porNome = (a, b) => compare(a.nome, b.nome);
const porDescricao = (a, b) => compare(a.descricao, b.descricao);

module.exports = { porDescricao, porNome };

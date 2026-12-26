const { compare } = new Intl.Collator('pt-BR', { numeric: true });

// Ordem alfabética do português: "Água" fica no A.
const porNome = (a, b) => compare(a.nome, b.nome);

module.exports = { porNome };

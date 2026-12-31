// A mesma conta de `chave_do_nome` (v006), que só as escritas podem executar. `porProduto.test.js` confere que as duas dão igual.
const CHAVE_DO_NOME = String.raw`trim(lower(regexp_replace(regexp_replace(normalize(nome, NFD), '[\u0300-\u036f]', '', 'g'), '\s+', ' ', 'g')))`;

// O que faz duas linhas serem o mesmo produto: o produto e unidade do catálogo ou, no escrito à mão, a unidade e o nome.
const CHAVE_DO_PRODUTO = `coalesce(produto_unidade_id::text, unidade_digitada_id::text || ' ' || ${CHAVE_DO_NOME})`;

module.exports = { CHAVE_DO_NOME, CHAVE_DO_PRODUTO };

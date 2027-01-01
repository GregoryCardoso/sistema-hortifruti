// Lista que só cresce, em ordem. Migração já aplicada nunca é editada: o executor recusa. Para corrigir, crie outra.
// Nunca use `begin`, `commit` ou `rollback` no SQL: cada migração já roda em uma transação, e isso impediria desfazê-la.
const v001 = require('./v001_papel_leitura');
const v002 = require('./v002_tabelas');
const v003 = require('./v003_seguranca');
const v004 = require('./v004_cliente_desativado');
const v005 = require('./v005_produtos');
const v006 = require('./v006_clientes_e_pessoas');
const v007 = require('./v007_pedidos');
const v008 = require('./v008_nota_edicoes');
const v009 = require('./v009_pedido_da_equipe');
const v010 = require('./v010_emitir_com_data');
const v011 = require('./v011_fornecedores');
const v012 = require('./v012_coleta_por_fornecedor');
const v013 = require('./v013_encomendas');
const v014 = require('./v014_preco_de_compra');
const v015 = require('./v015_pagamento_ao_fornecedor');
const v016 = require('./v016_perdas');
const v017 = require('./v017_entrega_com_foto');
const v018 = require('./v018_credito');
const v019 = require('./v019_venda_na_pedra');
const v020 = require('./v020_contagens');
const v021 = require('./v021_financeiro');
const v022 = require('./v022_papel_fornecedor');
const v023 = require('./v023_acesso_do_fornecedor');
const v024 = require('./v024_minhas_entregas');
const v025 = require('./v025_contas_mais_rapidas');
const v026 = require('./v026_versao_das_configuracoes');
const v027 = require('./v027_corrigir');

const MIGRATIONS = Object.freeze([v001, v002, v003, v004, v005, v006, v007, v008, v009, v010, v011, v012, v013, v014, v015, v016, v017, v018, v019, v020, v021, v022, v023, v024, v025, v026, v027]);

module.exports = { MIGRATIONS };

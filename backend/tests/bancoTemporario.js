const { randomBytes } = require('crypto');
const env = require('../src/config/env');
const { createClient, createPool } = require('../src/config/database');
const { migrarBanco } = require('../src/config/migrar');
const v003 = require('../src/config/migrations/v003_seguranca');
const v004 = require('../src/config/migrations/v004_cliente_desativado');
const v009 = require('../src/config/migrations/v009_pedido_da_equipe');

const NOME = /^pedidos_teste_tmp_(\d+)_[0-9a-f]+$/;
const UMA_HORA_MS = 60 * 60 * 1000;

// Criar e apagar banco exige estar conectado em outro: usa o pedidos_teste.
async function comoAdmin(fn) {
  const client = createClient(env.db);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function apagarBanco(client, nome) {
  if (!NOME.test(nome)) throw new Error(`Só apago banco temporário de teste, e não ${nome}.`);
  await client.query(`drop database if exists "${nome}" with (force)`);
}

// Um banco só deste arquivo de teste. Chame `apagar` no afterAll.
async function criarBanco({ migrar = true } = {}) {
  const nome = `pedidos_teste_tmp_${Date.now()}_${randomBytes(4).toString('hex')}`;
  const config = { ...env.db, database: nome };
  await comoAdmin((client) => client.query(`create database "${nome}" template template0`));
  const pool = createPool(config);
  const apagar = async () => {
    if (!pool.ending) await pool.end();
    await comoAdmin((client) => apagarBanco(client, nome));
  };
  try {
    if (migrar) await migrarBanco(config);
  } catch (err) {
    await apagar();
    throw err;
  }
  return { pool, nome, apagar };
}

// O RLS de `notas` e o de `vendas_pedra` usam o relógio do banco, que nenhum teste controla. Troca só o `now()` dele por um instante fixo: o resto da regra continua o da migração.
async function pararRelogioDoRls(pool, instante, tabela = 'notas') {
  const { rows } = await pool.query("select qual from pg_policies where schemaname = 'public' and tablename = $1 and policyname = 'ler'", [tabela]);
  const RELOGIO = /now\(\)|'[^']+'::timestamp with time zone/g;
  if (!RELOGIO.test(rows[0].qual)) throw new Error(`A política de ${tabela} não usa mais now().`);
  await pool.query(`alter policy ler on ${tabela} using (${rows[0].qual.replace(RELOGIO, `'${new Date(instante).toISOString()}'::timestamptz`)})`);
}

// Para os testes das migrações anteriores, que voltam o banco à mão. Cada um desfaz também as migrações de depois dele.
// O lançamento feito depois da v012 não cabe na tabela de antes e sai.
const [RESUMO_DA_V003] = /create function resumo_financeiro[\s\S]*?\$\$[\s\S]*?\$\$;/.exec(v003.sql);
// O valor `fornecedor` do tipo `papel` fica: o PostgreSQL não remove valor de tipo. Apagar a coluna leva junto a regra dela.
const [PAPEL_DA_V004] = /create or replace function meu_papel[\s\S]*?\$\$[\s\S]*?\$\$;/.exec(v004.sql);
const [EQUIPE_DA_V009] = /create function e_da_equipe[\s\S]*?\$\$[\s\S]*?\$\$;/.exec(v009.sql);
// A v025 só troca o texto de duas contas: não há o que desfazer.
const DESFAZER_V027 = ['coletas', 'vendas_pedra', 'perdas'].map((t) => `alter table ${t} drop column corrige_id;`).join(' ');
const DESFAZER_V026 = `${DESFAZER_V027} alter table configuracoes drop column versao;`;
const DESFAZER_V024 = `${DESFAZER_V026} drop function minha_conta(), minhas_entregas(), meus_recebimentos(), meu_fornecedor();`;
const DESFAZER_V023 = `${DESFAZER_V024} ${PAPEL_DA_V004} ${EQUIPE_DA_V009.replace('create', 'create or replace')}
  ${['unidades', 'produtos', 'produto_unidades', 'configuracoes'].map((t) => `alter policy ler on ${t} using ((select meu_papel()) is not null);`).join(' ')}
  alter table convites drop column fornecedor_id; alter table perfis drop column fornecedor_id;`;
const DESFAZER_V022 = DESFAZER_V023;
const DESFAZER_V021 = `${DESFAZER_V022} alter table lancamentos drop column pago_por; drop function resumo_financeiro(date, date); ${RESUMO_DA_V003}
  revoke execute on function resumo_financeiro(date, date) from public; grant execute on function resumo_financeiro(date, date) to app_leitura;`;
const DESFAZER_V020 = `${DESFAZER_V021} drop table contagens;`;
const DESFAZER_V019 = `${DESFAZER_V020}
  alter table venda_pedra_itens drop constraint venda_pedra_itens_check, drop column unidade, drop column conteudo, alter column nome drop not null;
  alter table venda_pedra_itens rename column nome to nome_digitado;
  alter table venda_pedra_itens add constraint venda_pedra_itens_check
    check (produto_unidade_id is not null or (nome_digitado is not null and unidade_digitada_id is not null));
  alter table vendas_pedra drop column vendida_em;`;
const DESFAZER_V018 = `${DESFAZER_V019}
  drop function saldos_a_receber(); drop view pagamentos_resumo;
  drop index aplicacao_ativa, aplicacoes_por_pagamento, aplicacoes_por_uso, pagamentos_por_cliente;
  alter table pagamento_notas drop column uso_id;
  create unique index aplicacao_ativa on pagamento_notas (pagamento_id, nota_id) where desfeita_em is null;`;
const DESFAZER_V017 = `${DESFAZER_V018} drop index fotos_por_nota; alter table notas drop column endereco_entregue;`;
const DESFAZER_V016 = `${DESFAZER_V017} drop table perdas;`;
const DESFAZER_V015 = `${DESFAZER_V016} drop view fornecedores_resumo; drop table pagamentos_fornecedor; drop type metodo_ao_fornecedor;`;
const DESFAZER_V014 = `${DESFAZER_V015} drop table coleta_precos;`;
const DESFAZER_V013 = `${DESFAZER_V014} drop function encomendas_a_buscar(); drop table encomenda_precos, encomenda_coletas, encomendas;`;
const DESFAZER_V012 = `${DESFAZER_V013}
  delete from coletas where data_entrega is null or unidade_digitada_id is not null;
  drop index coletas_por_dia, coletas_por_item, coletas_por_fornecedor;
  alter table coletas drop column unidade_digitada_id, drop column nome, drop column unidade, drop column conteudo, drop column fornecedor_id,
    drop column recebido_em, drop column anulado_por, drop column anulado_em, drop column motivo_anulacao, alter column data_entrega set not null;
  alter table coletas rename column quantidade to qtd_coletada;
  alter table coletas rename column lancado_por to atualizado_por;
  alter table coletas rename column lancado_em to atualizado_em;
  alter table coletas add constraint coletas_data_entrega_produto_unidade_id_key unique (data_entrega, produto_unidade_id),
    add constraint coletas_pedido_item_id_key unique (pedido_item_id),
    add constraint coletas_check check (num_nonnulls(produto_unidade_id, pedido_item_id) = 1);`;
const DESFAZER_V011 = `${DESFAZER_V012} drop function fornecedores_da_coleta(); drop table fornecedores;`;
const DESFAZER_V010 = `${DESFAZER_V011}
  drop index nota_unica_do_dia; alter table notas drop column repetida_no_dia; alter table nota_historico drop column data_antes, drop column data_depois;
  create unique index nota_unica_do_dia on notas (cliente_id, endereco_id, data_entrega) where status in ('aberta', 'confirmada');`;

// Sobras de execução interrompida. Os recentes podem ser de outra execução em andamento.
async function apagarEsquecidos() {
  await comoAdmin(async (client) => {
    const { rows } = await client.query('select datname from pg_database');
    for (const { datname } of rows) {
      const criadoEm = NOME.exec(datname)?.[1];
      if (criadoEm && Date.now() - Number(criadoEm) > UMA_HORA_MS) await apagarBanco(client, datname);
    }
  });
}

module.exports = { DESFAZER_V010, DESFAZER_V011, DESFAZER_V012, DESFAZER_V013, DESFAZER_V014, DESFAZER_V015, DESFAZER_V016, DESFAZER_V017, DESFAZER_V018, DESFAZER_V019, DESFAZER_V020, DESFAZER_V021, DESFAZER_V022, DESFAZER_V023, DESFAZER_V024, DESFAZER_V026, DESFAZER_V027, criarBanco, apagarBanco, apagarEsquecidos, pararRelogioDoRls };

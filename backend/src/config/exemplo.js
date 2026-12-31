// Dados fictícios para experimentar o sistema. Só insere: nunca altera nem apaga.
const { createHash } = require('crypto');
const { createPool } = require('./database');
const { isTestDatabase } = require('./env');
const { AVISO_PENDENTES, migracoesPendentes } = require('./migrar');
const { escrever } = require('./transacao');
const { diaEmSaoPaulo, somarDias } = require('../lib/datas');
const { PODE_ENTRAR, travarAdmins } = require('../models/perfilModel');
const { criarLinkDoPerfil } = require('../services/conviteService');

const HOSTS_LOCAIS = ['127.0.0.1', 'localhost', '::1'];
const CHAVE_DA_TRAVA = 20261227;

// Id sempre igual para o mesmo nome. Assim, repetir o comando não duplica.
function idDe(nome) {
  const h = createHash('sha256').update(`exemplo:${nome}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const ADMIN = idDe('admin');
const FUNCIONARIO_1 = idDe('funcionario-1');
const FUNCIONARIO_2 = idDe('funcionario-2');
const USUARIO_A = idDe('usuario-a');
const USUARIO_B = idDe('usuario-b');
const CLIENTE_A = idDe('cliente-a');
const CLIENTE_B = idDe('cliente-b');
const ENDERECO_A1 = idDe('endereco-a1');
const ENDERECO_A2 = idDe('endereco-a2');
const ENDERECO_B = idDe('endereco-b');
const TOMATE_CAIXA = idDe('tomate-caixa');
const TOMATE_KG = idDe('tomate-kg');
const ALFACE_MOLHO = idDe('alface-molho');
const COUVE_MOLHO = idDe('couve-molho');
const BATATA_SACO = idDe('batata-saco');
const RUCULA_MOLHO = idDe('rucula-molho');

const CLIENTES = [
  { id: CLIENTE_A, nome: 'Mercado do João (exemplo)', telefone: '10900000004' },
  { id: CLIENTE_B, nome: 'Restaurante da Maria (exemplo)', telefone: '10900000005' },
];
const PERFIS = [
  { id: ADMIN, nome: 'Admin (exemplo)', telefone: '10900000001', papel: 'admin' },
  { id: FUNCIONARIO_1, nome: 'Funcionário 1 (exemplo)', telefone: '10900000002', papel: 'funcionario' },
  { id: FUNCIONARIO_2, nome: 'Funcionário 2 (exemplo)', telefone: '10900000003', papel: 'funcionario' },
  { id: USUARIO_A, nome: 'João (exemplo)', telefone: '10900000004', papel: 'cliente', cliente_id: CLIENTE_A },
  { id: USUARIO_B, nome: 'Maria (exemplo)', telefone: '10900000005', papel: 'cliente', cliente_id: CLIENTE_B },
];
const ENDERECOS = [
  { id: ENDERECO_A1, cliente_id: CLIENTE_A, descricao: 'Rua das Flores, 120, Centro', referencia: 'Ao lado da padaria' },
  { id: ENDERECO_A2, cliente_id: CLIENTE_A, descricao: 'Avenida Brasil, 900, Jardim Novo' },
  { id: ENDERECO_B, cliente_id: CLIENTE_B, descricao: 'Rua do Comércio, 45, Centro', referencia: 'Entrada pelos fundos' },
];
// `unidade` é o nome criado pela migração. `preco` vazio aparece como "Preço a confirmar".
const PRODUTOS = [
  {
    nome: 'Tomate italiano',
    categoria: 'Legumes',
    unidades: [
      { id: TOMATE_CAIXA, unidade: 'Caixa', conteudo: '20 kg', principal: true, preco: '75.00' },
      { id: TOMATE_KG, unidade: 'Kg', preco: '4.50' },
    ],
  },
  { nome: 'Alface crespa', categoria: 'Folhas', unidades: [{ id: ALFACE_MOLHO, unidade: 'Molho', principal: true, preco: '3.00' }] },
  { nome: 'Couve manteiga', categoria: 'Folhas', unidades: [{ id: COUVE_MOLHO, unidade: 'Molho', principal: true, preco: '2.50' }] },
  {
    nome: 'Batata lavada',
    categoria: 'Legumes',
    disponivel: false,
    unidades: [{ id: BATATA_SACO, unidade: 'Saco', conteudo: '50 kg', principal: true, preco: '120.00' }],
  },
  { nome: 'Rúcula', categoria: 'Folhas', unidades: [{ id: RUCULA_MOLHO, unidade: 'Molho', principal: true }] },
];

function conferirDestino({ host, database }, nodeEnv) {
  if (nodeEnv === 'production') throw new Error('Este comando não roda em produção.');
  if (!HOSTS_LOCAIS.includes(host)) throw new Error('Este comando só roda em banco deste computador (PGHOST 127.0.0.1).');
  if (database !== 'pedidos' && !isTestDatabase(database)) {
    throw new Error('Este comando só roda nos bancos pedidos e pedidos_teste.');
  }
}

// Um banco com pessoas e nenhuma de exemplo pode ser o de verdade, aberto por um túnel.
async function conferirConteudo(db) {
  const { rows } = await db.query(
    `select count(*) > 0 and not coalesce(bool_or(id = any($1::uuid[])), false) as de_verdade
     from (select id from clientes union all select id from perfis) pessoas`,
    [[...CLIENTES, ...PERFIS].map((pessoa) => pessoa.id)]
  );
  if (rows[0].de_verdade) throw new Error('Este banco já tem clientes ou pessoas que não são de exemplo.');
}

// Tabela e colunas vêm deste arquivo, nunca de fora. Devolve se inseriu.
async function inserir(db, tabela, linha) {
  const colunas = Object.keys(linha);
  const { rowCount } = await db.query(
    `insert into ${tabela} (${colunas.join(', ')}) values (${colunas.map((_, i) => `$${i + 1}`).join(', ')})
     on conflict do nothing`,
    Object.values(linha)
  );
  return rowCount === 1;
}

async function existe(db, tabela, id) {
  return (await db.query(`select 1 from ${tabela} where id = $1`, [id])).rowCount > 0;
}

// O próprio PostgreSQL entende o fuso no texto.
const as = (dia, hora) => `${dia} ${hora} America/Sao_Paulo`;

async function criarCadastros(db, hoje) {
  for (const cliente of CLIENTES) await inserir(db, 'clientes', cliente);
  for (const perfil of PERFIS) await inserir(db, 'perfis', perfil);
  for (const endereco of ENDERECOS) await inserir(db, 'enderecos', endereco);

  const preco = { valido_desde: as(somarDias(hoje, -30), '00:00'), definido_por: ADMIN };
  for (const { unidades, ...produto } of PRODUTOS) {
    const produtoId = idDe(`produto-${produto.nome}`);
    await inserir(db, 'produtos', { id: produtoId, ...produto });
    for (const { unidade, preco: valor, ...opcao } of unidades) {
      // Se já existe, nem procura a unidade: ela pode ter mudado de nome.
      if (!(await existe(db, 'produto_unidades', opcao.id))) {
        // A marca só vale para a que for criada aqui (RN57).
        await inserir(db, 'unidades', { nome: unidade, aceita_fracao: unidade === 'Kg' });
        // Pela chave: o admin pode ter mudado só a escrita, e aí a unidade acima não foi criada.
        const { rows } = await db.query('select id from unidades where chave_do_nome(nome) = chave_do_nome($1)', [unidade]);
        await inserir(db, 'produto_unidades', { ...opcao, produto_id: produtoId, unidade_id: rows[0].id });
      }
      if (valor) await inserir(db, 'precos', { ...preco, id: idDe(`preco-${opcao.id}`), produto_unidade_id: opcao.id, valor });
    }
  }
  await inserir(db, 'precos', {
    ...preco,
    id: idDe('preco-do-cliente-a'),
    produto_unidade_id: TOMATE_CAIXA,
    cliente_id: CLIENTE_A,
    valor: '70.00',
  });
}

const item = (produtoUnidadeId, qtd, preco) => ({ produto_unidade_id: produtoUnidadeId, qtd_pedida: qtd, preco_unitario: preco });

// As combinações de endereço e dia não se repetem hoje nem quando o comando roda de novo amanhã.
function montarNotas(hoje) {
  const notaA = { cliente_id: CLIENTE_A, endereco_id: ENDERECO_A1, pedidoPor: USUARIO_A };
  const notaB = { cliente_id: CLIENTE_B, endereco_id: ENDERECO_B, pedidoPor: USUARIO_B };
  return [
    {
      ...notaA,
      dia: somarDias(hoje, 1),
      status: 'aberta',
      pedidos: [
        [item(TOMATE_CAIXA, 3, '70.00'), item(ALFACE_MOLHO, 10, '3.00')],
        [item(RUCULA_MOLHO, 5, null), { nome_digitado: 'Jiló', situacao: 'aguardando', qtd_pedida: 1, observacao: 'Se tiver, bem verde' }],
      ],
    },
    {
      ...notaB,
      dia: hoje,
      status: 'confirmada',
      pedidos: [[item(TOMATE_CAIXA, 2, '75.00'), item(COUVE_MOLHO, 12, '2.50')], [item(TOMATE_KG, '3.5', '4.50')]],
    },
    { ...notaA, dia: somarDias(hoje, -1), status: 'em_rota', pedidos: [[item(TOMATE_CAIXA, 5, '70.00'), item(ALFACE_MOLHO, 20, '3.00')]] },
    {
      ...notaA,
      dia: somarDias(hoje, -3),
      status: 'entregue',
      entreguePor: FUNCIONARIO_1,
      pedidos: [[item(TOMATE_CAIXA, 4, '70.00'), item(COUVE_MOLHO, 10, '2.50')]],
      pagamento: { valor: '100.00', metodo: 'dinheiro' },
    },
    {
      ...notaB,
      dia: somarDias(hoje, -2),
      status: 'entregue',
      entreguePor: FUNCIONARIO_2,
      pedidos: [[item(TOMATE_CAIXA, 2, '75.00'), item(ALFACE_MOLHO, 15, '3.00')]],
      pagamento: { metodo: 'pix' },
    },
    {
      ...notaB,
      dia: somarDias(hoje, -4),
      status: 'entregue',
      entreguePor: FUNCIONARIO_1,
      pedidos: [[item(BATATA_SACO, 1, '120.00'), item(COUVE_MOLHO, 8, '2.50')]],
      pagamento: { metodo: 'cartao', motivoEstorno: 'Cartão recusado depois da venda (exemplo)' },
    },
    {
      ...notaA,
      endereco_id: ENDERECO_A2,
      dia: somarDias(hoje, -2),
      status: 'cancelada',
      motivo: 'Cliente desistiu da entrega (exemplo)',
      pedidos: [[item(ALFACE_MOLHO, 6, '3.00')]],
    },
  ];
}

// Passos de status até o atual, com quem fez e quando. Nenhum fica no futuro.
function montarHistorico({ dia, status, motivo, pedidoPor, entreguePor = FUNCIONARIO_1 }) {
  const passos = [
    { status_depois: 'aberta', feito_por: pedidoPor, feito_em: as(somarDias(dia, -2), '08:00') },
    { status_depois: 'confirmada', feito_por: ADMIN, feito_em: as(somarDias(dia, -1), '19:00') },
    { status_depois: 'em_rota', feito_por: entreguePor, feito_em: as(dia, '06:00') },
    { status_depois: 'entregue', feito_por: entreguePor, feito_em: as(dia, '09:00') },
  ];
  const feitos =
    status === 'cancelada'
      ? [passos[0], { status_depois: 'cancelada', feito_por: ADMIN, feito_em: as(somarDias(dia, -1), '19:00'), motivo }]
      : passos.slice(0, passos.findIndex((passo) => passo.status_depois === status) + 1);
  return feitos.map((passo, i) => ({ ...passo, status_antes: i === 0 ? null : feitos[i - 1].status_depois }));
}

// Devolve o id, ou undefined se já há nota do mesmo cliente, endereço e data, em qualquer status.
async function inserirNota(db, nota, historico) {
  const passo = (status) => historico.find((p) => p.status_depois === status);
  const { rows } = await db.query(
    `insert into notas (cliente_id, endereco_id, data_entrega, status, motivo_cancelamento, criada_em,
                        confirmada_por, confirmada_em, entregue_por, entregue_em)
     select $1::uuid, $2::uuid, $3::date, $4::status_nota, $5, $6::timestamptz,
            $7::uuid, $8::timestamptz, $9::uuid, $10::timestamptz
     where not exists (select 1 from notas where cliente_id = $1 and endereco_id = $2 and data_entrega = $3)
     on conflict do nothing
     returning id`,
    [
      nota.cliente_id,
      nota.endereco_id,
      nota.dia,
      nota.status,
      nota.motivo,
      historico[0].feito_em,
      passo('confirmada')?.feito_por,
      passo('confirmada')?.feito_em,
      passo('entregue')?.feito_por,
      passo('entregue')?.feito_em,
    ]
  );
  return rows[0]?.id;
}

// Sem `valor`, paga a nota inteira. O id muda com o dia, porque cada dia do comando cria notas novas.
async function pagar(db, notaId, { cliente_id, dia, entreguePor, pagamento }) {
  const { metodo, motivoEstorno } = pagamento;
  const valor = pagamento.valor ?? (await db.query('select total from notas_resumo where id = $1', [notaId])).rows[0].total;
  const recebidoEm = as(dia, '09:10');
  const estornadoEm = as(dia, '15:00');
  const id = idDe(`pagamento-${cliente_id}-${dia}`);
  const criado = await inserir(db, 'pagamentos', {
    id,
    cliente_id,
    valor,
    metodo,
    recebido_por: entreguePor,
    recebido_em: recebidoEm,
    ...(motivoEstorno && { estornado_por: ADMIN, estornado_em: estornadoEm, motivo_estorno: motivoEstorno }),
  });
  if (!criado) return;
  await inserir(db, 'pagamento_notas', {
    pagamento_id: id,
    nota_id: notaId,
    valor_aplicado: valor,
    aplicado_por: entreguePor,
    aplicado_em: recebidoEm,
    ...(motivoEstorno && { desfeita_por: ADMIN, desfeita_em: estornadoEm, motivo_desfeita: motivoEstorno }),
  });
}

async function criarNota(db, nota) {
  const historico = montarHistorico(nota);
  const notaId = await inserirNota(db, nota, historico);
  if (!notaId) return false;
  for (const passo of historico) await inserir(db, 'nota_historico', { nota_id: notaId, ...passo });

  for (const [i, itens] of nota.pedidos.entries()) {
    const { rows } = await db.query(
      'insert into pedidos (nota_id, criado_por, criado_em) values ($1, $2, $3) returning id',
      [notaId, nota.pedidoPor, as(somarDias(nota.dia, -2), i === 0 ? '08:00' : '08:30')]
    );
    for (const linha of itens) {
      await db.query(
        `insert into pedido_itens (pedido_id, produto_unidade_id, nome_digitado, unidade_digitada_id, nome, unidade, conteudo,
                                   observacao, situacao, qtd_pedida, qtd_entregue, preco_unitario)
         select $1, $2::uuid, $3::text, case when $2::uuid is null then u.id end, coalesce($3, p.nome), u.nome,
                case when $2::uuid is not null then v.conteudo end, $5, $6::situacao_item, $7, $7, $8
         from produto_unidades v join produtos p on p.id = v.produto_id join unidades u on u.id = v.unidade_id
         where v.id = coalesce($2::uuid, $4::uuid)`,
        [
          rows[0].id,
          linha.produto_unidade_id,
          linha.nome_digitado,
          TOMATE_CAIXA, // o item digitado usa a mesma unidade: Caixa
          linha.observacao,
          linha.situacao ?? 'ok',
          linha.qtd_pedida,
          linha.preco_unitario,
        ]
      );
    }
  }
  if (nota.pagamento) await pagar(db, notaId, nota);
  return true;
}

async function criarVendaNaPedra(db, hoje) {
  const vendaId = idDe('venda-na-pedra');
  const criada = await inserir(db, 'vendas_pedra', {
    id: vendaId,
    data: hoje,
    valor_pix: '155.00',
    valor_dinheiro: '100.00',
    vendido_por: FUNCIONARIO_1,
  });
  if (!criada) return;
  for (const [produtoUnidadeId, quantidade, preco] of [[TOMATE_CAIXA, 3, '75.00'], [ALFACE_MOLHO, 10, '3.00']]) {
    // O nome, a unidade e o conteúdo de agora, como a API grava.
    await db.query(
      `insert into venda_pedra_itens (venda_id, produto_unidade_id, nome, unidade, conteudo, quantidade, preco_unitario)
       select $1, v.id, p.nome, u.nome, v.conteudo, $3, $4
       from produto_unidades v join produtos p on p.id = v.produto_id join unidades u on u.id = v.unidade_id where v.id = $2`,
      [vendaId, produtoUnidadeId, quantidade, preco]
    );
  }
}

async function criarLancamentos(db, hoje) {
  const lancamentos = [
    { tipo: 'despesa', categoria: 'Compra de mercadoria', descricao: 'Produtor de tomate (exemplo), a pagar', valor: '480.00' },
    { tipo: 'receita_avulsa', categoria: 'Outras receitas', descricao: 'Venda de caixas usadas (exemplo)', valor: '60.00', pago_em: hoje, metodo: 'dinheiro' },
    { tipo: 'retirada', categoria: 'Retirada de sócio', descricao: 'Retirada (exemplo)', valor: '200.00', pago_em: hoje, metodo: 'pix', socio_id: ADMIN },
  ];
  for (const { categoria, ...lancamento } of lancamentos) {
    const id = idDe(`lancamento-${lancamento.tipo}`);
    // Se já existe, nem procura a categoria: ela pode ter mudado de nome.
    if (await existe(db, 'lancamentos', id)) continue;
    await inserir(db, 'categorias_financeiras', { nome: categoria, tipo: lancamento.tipo });
    const { rows } = await db.query('select id from categorias_financeiras where nome = $1 and tipo = $2', [categoria, lancamento.tipo]);
    await inserir(db, 'lancamentos', { id, ...lancamento, categoria_id: rows[0].id, data: hoje, criado_por: ADMIN });
  }
}

// Um link por pessoa de exemplo, em nome do Admin (exemplo). Sem `todas`, só para quem não tem senha.
async function criarLinks(db, { todas, now }) {
  const { rows } = await db.query(
    `select p.id from perfis p
     where p.id = any($1::uuid[]) and ${PODE_ENTRAR}
       and ($2 or not exists (select 1 from credenciais c where c.perfil_id = p.id))
     order by p.telefone`,
    [PERFIS.map((perfil) => perfil.id), todas]
  );
  const links = [];
  for (const { id } of rows) links.push(await criarLinkDoPerfil(db, { perfilId: id, criadoPor: ADMIN, now }));
  return links;
}

// `config` é o `db` do env.js. Recusa antes de gravar qualquer coisa. Devolve { notasCriadas, links }.
// `linksParaTodas` troca também o link de quem já tem senha, e encerra as sessões dessas pessoas.
async function criarExemplo(config, { nodeEnv = process.env.NODE_ENV, now = () => new Date(), linksParaTodas = false } = {}) {
  conferirDestino(config, nodeEnv);
  const pool = createPool(config);
  try {
    let pendentes;
    try {
      pendentes = await migracoesPendentes(pool);
    } catch (err) {
      throw new Error(`O banco não respondeu (${err.code || err.message}). Para ligar, rode "npm run banco".`, { cause: err });
    }
    if (pendentes.length > 0) throw new Error(AVISO_PENDENTES);

    return await escrever(pool, async (db) => {
      await db.query('select pg_advisory_xact_lock($1)', [CHAVE_DA_TRAVA]);
      // Antes de gravar qualquer linha: sem isto, os links e a edição de uma pessoa de exemplo esperariam um pelo outro.
      await travarAdmins(db);
      await conferirConteudo(db);
      const hoje = diaEmSaoPaulo(now());
      await criarCadastros(db, hoje);
      let notasCriadas = 0;
      for (const nota of montarNotas(hoje)) if (await criarNota(db, nota)) notasCriadas += 1;
      await criarVendaNaPedra(db, hoje);
      await criarLancamentos(db, hoje);
      return { notasCriadas, links: await criarLinks(db, { todas: linksParaTodas, now }) };
    });
  } finally {
    await pool.end();
  }
}

module.exports = { criarExemplo };

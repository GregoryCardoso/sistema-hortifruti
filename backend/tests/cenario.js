// Cenário completo para os testes de isolamento: dados em todas as tabelas, de três clientes, três fornecedores e quatro papéis.
// O cliente C e o fornecedor C estão desativados, e a pessoa de cada um, ativa (RN52 e RN65).
// Cada linha guarda de quem é, e `deveVer` diz quem pode lê-la. A regra é escrita aqui de novo, sem copiar o SQL.
const { randomUUID } = require('crypto');

const DONOS = ['A', 'B', 'C'];
const DIAS = [-2, -1, 0, 1, 2];
// Dias, contados de hoje, em que o funcionário vê a nota (seção 2 e critério 15).
const FUNCIONARIO_VE = {
  aberta: [0, 1],
  confirmada: [-2, -1, 0, 1],
  em_rota: [-2, -1, 0, 1],
  entregue: [0, 1],
  cancelada: [0, 1],
};
const STATUS = Object.keys(FUNCIONARIO_VE);

// Coluna que identifica a linha. Tabela nova entra aqui, com a sua regra em REGRAS ou em PROIBIDAS.
const CHAVES = { credenciais: 'perfil_id', migracoes: 'versao' };
const chaveDe = (tabela) => CHAVES[tabela] ?? 'id';

// Nem o admin lê por app_leitura.
const PROIBIDAS = ['credenciais', 'sessoes', 'convites', 'migracoes'];

const funcionarioVeNota = (nota) => FUNCIONARIO_VE[nota.status].includes(nota.dia);
// O fornecedor não lê nada, menos o próprio perfil. Toda tabela diz isso: sem a linha dele, o teste quebra.
const nunca = () => false;
const daNota = {
  cliente: (l, v) => l.dono === v.cliente,
  funcionario: (l) => funcionarioVeNota(l.nota),
  fornecedor: nunca,
};
const soAdmin = { cliente: nunca, funcionario: nunca, fornecedor: nunca };
const menosFornecedor = { cliente: () => true, funcionario: () => true, fornecedor: nunca };
const doCliente = { cliente: (l, v) => l.dono === v.cliente, funcionario: () => true, fornecedor: nunca };
const vendaDoDia = { cliente: nunca, funcionario: (l, v) => l.vendidoPor === v.id && l.dia === 0, fornecedor: nunca };
const doPagamento = { cliente: (l, v) => l.dono === v.cliente, funcionario: (l, v) => l.recebidoPor === v.id, fornecedor: nunca };
const oProprio = (l, v) => l.chave === v.id;

// O admin vê tudo.
const REGRAS = {
  clientes: doCliente,
  perfis: { cliente: oProprio, funcionario: oProprio, fornecedor: oProprio },
  enderecos: doCliente,
  unidades: menosFornecedor,
  produtos: menosFornecedor,
  produto_unidades: menosFornecedor,
  configuracoes: menosFornecedor,
  precos: { cliente: (l, v) => l.dono === null || l.dono === v.cliente, funcionario: () => true, fornecedor: nunca },
  notas: daNota,
  notas_resumo: daNota,
  pedidos: daNota,
  pedido_itens: daNota,
  pedido_versoes: daNota,
  nota_edicoes: daNota,
  nota_historico: daNota,
  nota_fotos: daNota,
  pagamentos: doPagamento,
  pagamentos_resumo: doPagamento,
  pagamento_notas: {
    cliente: (l, v) => l.dono === v.cliente,
    funcionario: (l, v) => funcionarioVeNota(l.nota) || l.recebidoPor === v.id,
    fornecedor: nunca,
  },
  coletas: { cliente: nunca, funcionario: () => true, fornecedor: nunca },
  coleta_precos: soAdmin,
  fornecedores: soAdmin,
  fornecedores_resumo: soAdmin,
  pagamentos_fornecedor: soAdmin,
  perdas: soAdmin,
  contagens: soAdmin,
  encomendas: soAdmin,
  encomenda_coletas: soAdmin,
  encomenda_precos: soAdmin,
  categorias_financeiras: soAdmin,
  lancamentos: soAdmin,
  vendas_pedra: vendaDoDia,
  venda_pedra_itens: vendaDoDia,
};

function deveVer(viewer, tabela, linha) {
  if (!viewer.ativo || viewer.cliente === 'C' || viewer.fornecedor === 'C') return false;
  return viewer.papel === 'admin' || REGRAS[tabela][viewer.papel](linha, viewer);
}

function montar(hoje) {
  const tabelas = {};
  const linhas = {};
  // `info` é o que a regra usa e não vai para o banco.
  function criar(tabela, colunas, info = {}) {
    const linha = { [chaveDe(tabela)]: randomUUID(), ...colunas };
    (tabelas[tabela] ??= []).push(linha);
    (linhas[tabela] ??= []).push({ chave: String(linha[chaveDe(tabela)]), nome: JSON.stringify(info), ...info });
    return linha.id;
  }
  const data = (dia) => {
    const d = new Date(`${hoje}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dia);
    return d.toISOString().slice(0, 10);
  };
  const agora = new Date().toISOString();
  const futuro = '2999-01-01T00:00:00Z';

  const clientes = {};
  for (const dono of DONOS) clientes[dono] = criar('clientes', { nome: dono, telefone: dono, ativo: dono !== 'C', criado_em: agora }, { dono });

  // Antes das pessoas e das coletas, que apontam para eles.
  const fornecedores = {};
  for (const dono of DONOS) {
    fornecedores[dono] = criar('fornecedores', { nome: `Fornecedor ${dono}`, telefone: '1', documento: '1', ativo: dono !== 'C', versao: 1, criado_em: agora }, { fornecedor: dono });
  }

  const viewers = {};
  function pessoa(nome, papel, cliente = null, ativo = true, fornecedor = null) {
    const id = criar(
      'perfis',
      { nome, telefone: nome, papel, cliente_id: clientes[cliente] ?? null, fornecedor_id: fornecedores[fornecedor] ?? null, ativo },
      { pessoa: nome }
    );
    viewers[nome] = { nome, id, papel, cliente, fornecedor, ativo };
    return id;
  }
  const admin = pessoa('admin', 'admin');
  pessoa('socio', 'admin');
  const f1 = pessoa('funcionario1', 'funcionario');
  const f2 = pessoa('funcionario2', 'funcionario');
  const usuarios = { A: pessoa('clienteA', 'cliente', 'A'), B: pessoa('clienteB', 'cliente', 'B'), C: pessoa('cliente-desativado', 'cliente', 'C') };
  pessoa('clienteA-segundo-usuario', 'cliente', 'A');
  pessoa('admin-inativo', 'admin', null, false);
  const fInativo = pessoa('funcionario-inativo', 'funcionario', null, false);
  pessoa('cliente-inativo', 'cliente', 'A', false);
  const entregadores = [
    pessoa('fornecedorA', 'fornecedor', null, true, 'A'),
    pessoa('fornecedorB', 'fornecedor', null, true, 'B'),
    pessoa('fornecedor-desativado', 'fornecedor', null, true, 'C'),
  ];
  pessoa('fornecedorA-segunda-pessoa', 'fornecedor', null, true, 'A');
  pessoa('fornecedor-inativo', 'fornecedor', null, false, 'A');
  viewers.inexistente = { nome: 'inexistente', id: randomUUID(), ativo: false };
  viewers['nao-definido'] = { nome: 'nao-definido', id: null, ativo: false };
  viewers.vazio = { nome: 'vazio', id: '', ativo: false };

  for (const perfil of [admin, ...Object.values(usuarios), ...entregadores]) {
    criar('credenciais', { perfil_id: perfil, senha_hash: 'x', atualizada_em: agora });
    criar('sessoes', { perfil_id: perfil, token_hash: randomUUID(), criada_em: agora, expira_em: futuro });
  }
  for (const dono of DONOS) {
    criar('convites', { token_hash: randomUUID(), nome: dono, telefone: dono, papel: 'cliente', cliente_id: clientes[dono], criado_por: admin, expira_em: futuro });
    criar('convites', { token_hash: randomUUID(), nome: dono, telefone: `f${dono}`, papel: 'fornecedor', fornecedor_id: fornecedores[dono], criado_por: admin, expira_em: futuro });
  }

  const unidade = criar('unidades', { nome: 'Unidade do cenário', ativo: true });
  const produto = criar('produtos', { nome: 'Tomate', disponivel: true, ativo: true });
  const produtoUnidade = criar('produto_unidades', { produto_id: produto, unidade_id: unidade, principal: true, ativo: true });
  for (const [dono, valor] of [[null, '10.00'], ['A', '9.00'], ['B', '8.00'], ['C', '7.00']]) {
    criar('precos', { produto_unidade_id: produtoUnidade, cliente_id: clientes[dono] ?? null, valor, valido_desde: agora, definido_por: admin }, { dono });
  }

  const coletado = { nome: 'Tomate', unidade: 'Unidade do cenário', quantidade: 1, lancado_em: agora, recebido_em: agora };

  // Quem recebeu e, junto, quanto: 20 + 30 valendo, e 7 já desfeitos. A nota soma 100, então o saldo é 50.
  const recebimentos = [[f1, '20.00'], [f2, '30.00'], [admin, '7.00', true]];
  const pagamento = (dono, recebidoPor, valor, estornado) =>
    criar(
      'pagamentos',
      {
        cliente_id: clientes[dono], valor, metodo: 'pix', recebido_por: recebidoPor, recebido_em: agora,
        ...(estornado && { estornado_por: admin, estornado_em: agora, motivo_estorno: 'erro' }),
      },
      { dono, recebidoPor }
    );

  for (const dono of DONOS) {
    // Um endereço por status, porque só cabe uma nota ativa por endereço e dia.
    for (const status of STATUS) {
      const endereco = criar('enderecos', { cliente_id: clientes[dono], descricao: status, ativo: true }, { dono });
      for (const dia of DIAS) {
        const nota = { status, dia };
        const info = { dono, nota };
        const notaId = criar(
          'notas',
          {
            cliente_id: clientes[dono], endereco_id: endereco, data_entrega: data(dia), status, criada_em: agora,
            ...(status === 'entregue' && { entregue_por: f1, entregue_em: agora }),
            ...(status === 'cancelada' && { motivo_cancelamento: 'desistiu' }),
          },
          info
        );
        for (const situacao of ['enviado', 'cancelado']) {
          const pedido = criar('pedidos', { nota_id: notaId, status: situacao, criado_por: usuarios[dono], criado_em: agora }, info);
          const item = criar(
            'pedido_itens',
            { pedido_id: pedido, produto_unidade_id: produtoUnidade, nome: 'Tomate', unidade: 'Unidade do cenário', situacao: 'ok', qtd_pedida: 3, qtd_entregue: 2.5, preco_unitario: '40.00' },
            info
          );
          criar('pedido_versoes', { pedido_id: pedido, conteudo: { itens: [] }, alterado_por: usuarios[dono], alterado_em: agora }, info);
          criar('nota_edicoes', { nota_id: notaId, pedido_item_id: item, qtd_antes: 3, qtd_depois: 2.5, motivo: 'faltou', editado_por: admin, editado_em: agora }, info);
          // De antes da 1.10: só estas têm data de entrega e item do pedido.
          criar('coletas', { ...coletado, data_entrega: data(dia), pedido_item_id: item, lancado_por: f1 }, info);
        }
        criar('nota_historico', { nota_id: notaId, status_depois: status, automatico: false, feito_por: admin, feito_em: agora }, info);
        criar('nota_fotos', { nota_id: notaId, foto_path: 'x.jpg', enviada_por: f1, tirada_em: agora, recebida_em: agora }, info);
        // O banco não confere se a nota foi entregue (RN29 é do service). Assim há pagamento em todo status e dia.
        for (const [recebidoPor, valor, desfeita] of recebimentos) {
          criar(
            'pagamento_notas',
            {
              pagamento_id: pagamento(dono, recebidoPor, valor, desfeita), nota_id: notaId, valor_aplicado: valor, aplicado_por: recebidoPor, aplicado_em: agora,
              ...(desfeita && { desfeita_por: admin, desfeita_em: agora, motivo_desfeita: 'erro' }),
            },
            { ...info, recebidoPor }
          );
        }
      }
    }
    // Só crédito, sem aplicação.
    for (const recebidoPor of [f1, f2, admin]) pagamento(dono, recebidoPor, '5.00');
  }
  for (const dia of DIAS) {
    criar('coletas', { ...coletado, data_entrega: data(dia), produto_unidade_id: produtoUnidade, lancado_por: f2 }, { dia });
  }

  for (const [dele, fornecedor] of Object.entries(fornecedores)) {
    for (const lancadoPor of [f1, f2, admin]) {
      for (const produtoLancado of [{ produto_unidade_id: produtoUnidade }, { unidade_digitada_id: unidade }]) {
        criar('coletas', { ...coletado, ...produtoLancado, fornecedor_id: fornecedor, lancado_por: lancadoPor }, { fornecedor: dele, lancadoPor });
      }
      criar(
        'coletas',
        { ...coletado, produto_unidade_id: produtoUnidade, fornecedor_id: fornecedor, lancado_por: lancadoPor, anulado_por: admin, anulado_em: agora, motivo_anulacao: 'erro' },
        { fornecedor: dele, lancadoPor, anulado: true }
      );
    }
  }

  // Em nome do funcionário e abatida pelo lançamento dele: nem assim ele lê. De cada fornecedor, uma aberta, uma completa e uma cancelada.
  const SITUACOES = [['aberta', 5], ['completa', 1], ['cancelada', 5]];
  for (const [dele, fornecedor, situacao, quantidade] of Object.entries(fornecedores).flatMap((f) => SITUACOES.map((s) => [...f, ...s]))) {
    const doFuncionario = tabelas.coletas.find((k) => k.fornecedor_id === fornecedor && k.lancado_por === f1);
    const info = { fornecedor: dele, situacao };
    const encomenda = criar(
      'encomendas',
      {
        fornecedor_id: fornecedor, produto_unidade_id: produtoUnidade, nome: 'Tomate', unidade: 'Unidade do cenário', quantidade, encomendado_por: f1, encomendado_em: agora,
        ...(situacao === 'cancelada' && { cancelado_por: admin, cancelado_em: agora, motivo_cancelamento: 'Não vai chegar' }),
      },
      info
    );
    if (situacao === 'completa') criar('encomenda_coletas', { encomenda_id: encomenda, coleta_id: doFuncionario.id, quantidade: 1 }, info);
    criar('encomenda_precos', { encomenda_id: encomenda, preco_unitario: '38.00', definido_por: admin, definido_em: agora, trocado_em: agora }, { ...info, trocado: true });
    criar('encomenda_precos', { encomenda_id: encomenda, preco_unitario: '40.00', definido_por: admin, definido_em: agora }, info);
  }

  // Preço de compra em lançamento de cada pessoa, com o anterior guardado: nem quem lançou lê.
  for (const coleta of tabelas.coletas.filter((k) => k.fornecedor_id)) {
    const info = { lancadoPor: coleta.lancado_por };
    criar('coleta_precos', { coleta_id: coleta.id, preco_unitario: '38.00', da_encomenda: true, definido_por: admin, definido_em: agora, trocado_em: agora }, { ...info, trocado: true });
    criar('coleta_precos', { coleta_id: coleta.id, preco_unitario: '40.00', da_encomenda: false, definido_por: admin, definido_em: agora }, info);
  }

  // Pagamento ao fornecedor, também em nome do funcionário: nem assim ele lê. Um valendo e um estornado.
  for (const [dele, fornecedor] of Object.entries(fornecedores)) {
    for (const [lancadoPor, metodo, estornado] of [[admin, 'cheque', false], [f1, 'pix', true]]) {
      criar(
        'pagamentos_fornecedor',
        {
          fornecedor_id: fornecedor, valor: '37.77', metodo, pago_em: hoje, lancado_por: lancadoPor, lancado_em: agora,
          ...(estornado && { estornado_por: admin, estornado_em: agora, motivo_estorno: 'erro' }),
        },
        { fornecedor: dele, lancadoPor, estornado }
      );
    }
  }

  // Também em nome do funcionário: nem assim ele lê. Do catálogo e escrita à mão, valendo e anulada.
  for (const lancadoPor of [admin, f1]) {
    for (const produtoPerdido of [{ produto_unidade_id: produtoUnidade }, { unidade_digitada_id: unidade }]) {
      for (const anulada of [false, true]) {
        criar(
          'perdas',
          {
            ...produtoPerdido, nome: 'Tomate', unidade: 'Unidade do cenário', quantidade: 1, motivo: 'Estragou', lancado_por: lancadoPor, lancado_em: agora,
            ...(anulada && { anulado_por: admin, anulado_em: agora, motivo_anulacao: 'erro' }),
          },
          { lancadoPor, anulada }
        );
      }
    }
  }

  // A contagem, também em nome do funcionário: nem assim ele lê.
  for (const contadoPor of [admin, f1]) {
    for (const produtoContado of [{ produto_unidade_id: produtoUnidade }, { unidade_digitada_id: unidade }]) {
      criar('contagens', { ...produtoContado, nome: 'Tomate', unidade: 'Unidade do cenário', quantidade: 3, contado_por: contadoPor, contado_em: agora }, { contadoPor });
    }
  }

  const categoria = {};
  for (const tipo of ['despesa', 'receita_avulsa', 'retirada']) {
    categoria[tipo] = criar('categorias_financeiras', { nome: 'Do cenário', tipo, ativo: true });
    // Um deles lançado em nome do funcionário: nem o próprio ele lê.
    criar('lancamentos', {
      tipo, categoria_id: categoria[tipo], valor: '10.00', data: hoje, pago_em: hoje,
      socio_id: tipo === 'retirada' ? admin : null, criado_por: tipo === 'despesa' ? f1 : admin, criado_em: agora,
    });
  }

  for (const vendidoPor of [f1, f2, fInativo, admin]) {
    for (const dia of DIAS) {
      for (const anulada of [false, true]) {
        const info = { vendidoPor, dia };
        const venda = criar(
          'vendas_pedra',
          {
            data: data(dia), valor_pix: '10.00', valor_dinheiro: '0.00', valor_cartao: '0.00', vendido_por: vendidoPor, criado_em: agora,
            ...(anulada && { anulada_por: admin, anulada_em: agora, motivo_anulacao: 'erro' }),
          },
          info
        );
        criar('venda_pedra_itens', { venda_id: venda, produto_unidade_id: produtoUnidade, nome: 'Tomate', unidade: 'Unidade do cenário', quantidade: 1, preco_unitario: '10.00' }, info);
      }
    }
  }
  return { tabelas, linhas, viewers };
}

// Sem `agora`, vale o relógio do banco, que é o do RLS.
async function criarCenario(db, agora = null) {
  const { rows } = await db.query("select (coalesce($1, now()) at time zone 'America/Sao_Paulo')::date as hoje", [agora]);
  const { hoje } = rows[0];
  const { tabelas, linhas, viewers } = montar(hoje);
  for (const [tabela, valores] of Object.entries(tabelas)) {
    const colunas = [...new Set(valores.flatMap((linha) => Object.keys(linha)))].join(', ');
    await db.query(`insert into ${tabela} (${colunas}) select ${colunas} from jsonb_populate_recordset(null::${tabela}, $1::jsonb)`, [
      JSON.stringify(valores),
    ]);
  }
  linhas.notas_resumo = linhas.notas;
  linhas.pagamentos_resumo = linhas.pagamentos;
  linhas.fornecedores_resumo = linhas.fornecedores;
  // Linhas que a própria migração criou, em tabelas sem dono.
  for (const tabela of ['unidades', 'configuracoes', 'categorias_financeiras']) {
    const existentes = await db.query(`select id::text as chave from ${tabela}`);
    linhas[tabela] = existentes.rows.map(({ chave }) => ({ chave, nome: 'inicial' }));
  }
  return { hoje, linhas, viewers: Object.values(viewers), viewer: viewers };
}

module.exports = { REGRAS, PROIBIDAS, DIAS, STATUS, chaveDe, criarCenario, deveVer };

// O que cada perfil vê, escrito de novo a partir da seção 5 do PROJETO.md, sem copiar o lib/telas.ts.
const { expect } = require('@playwright/test');

const MENUS = {
  cliente: [['Início', '/cliente/inicio/'], ['Catálogo', '/cliente/catalogo/'], ['Pedidos', '/cliente/pedidos/'], ['Notas', '/cliente/notas/']],
  admin: [['Pedidos', '/equipe/pedidos/'], ['Coleta', '/equipe/coleta/'], ['Entregas', '/equipe/entregas/'], ['Notas', '/equipe/notas/'], ['Mais', '/equipe/mais/']],
  funcionario: [['Hoje', '/equipe/hoje/'], ['Coleta', '/equipe/coleta/'], ['Entregas', '/equipe/entregas/'], ['Receber', '/equipe/receber/']],
  fornecedor: [['Minhas entregas', '/fornecedor/entregas/']],
};
const VENDA_NA_PEDRA = ['Venda na pedra', '/equipe/pedra/'];
const DENTRO_DE_MAIS = [
  ['Financeiro', '/equipe/mais/financeiro/'], VENDA_NA_PEDRA, ['Receber', '/equipe/receber/'], ['Produtos', '/equipe/mais/produtos/'], ['Unidades', '/equipe/mais/unidades/'],
  ['Preços do dia', '/equipe/mais/precos/'], ['Clientes', '/equipe/mais/clientes/'], ['Fornecedores', '/equipe/mais/fornecedores/'], ['Perdas', '/equipe/mais/perdas/'],
  ['Estoque', '/equipe/mais/estoque/'],
  ['Equipe', '/equipe/mais/equipe/'],
  ['Configurações', '/equipe/mais/configuracoes/'],
];
// A conta de um fornecedor.
const DO_FORNECEDOR = [['Fornecedor', '/equipe/mais/fornecedores/ver/'], ['Lançar pagamento', '/equipe/mais/fornecedores/pagar/'], ['Estornar pagamento', '/equipe/mais/fornecedores/estornar/']];
// A partir de Fornecedor: as pessoas com link de acesso, só pelo admin.
const DO_ACESSO = [['Acesso do fornecedor', '/equipe/mais/fornecedores/pessoas/'], ['Nova pessoa', '/equipe/mais/fornecedores/pessoa-nova/'], ['Editar pessoa', '/equipe/mais/fornecedores/pessoa/']];
// A partir de Financeiro, de Lançamentos e de Lançamento, só pelo admin.
const DO_FINANCEIRO = [
  ['Lançamentos', '/equipe/mais/financeiro/lancamentos/'], ['Lançar', '/equipe/mais/financeiro/lancar/'], ['Lançamento', '/equipe/mais/financeiro/lancamento/'],
  ['Anular lançamento financeiro', '/equipe/mais/financeiro/anular/'], ['Exportar mês', '/equipe/mais/financeiro/exportar/'],
  ['Recebido por pessoa', '/equipe/mais/financeiro/recebido/'], ['Mais vendidos', '/equipe/mais/financeiro/mais-vendidos/'],
  ['A receber', '/equipe/mais/financeiro/a-receber/'], ['A pagar', '/equipe/mais/financeiro/a-pagar/'],
];
// Abertas a partir de Produtos, de Unidades, de Clientes, de Fornecedores e de Equipe, só pelo admin.
const CADASTROS = [
  ['Novo produto', '/equipe/mais/produtos/novo/'], ['Editar produto', '/equipe/mais/produtos/editar/'],
  ['Nova unidade', '/equipe/mais/unidades/nova/'], ['Editar unidade', '/equipe/mais/unidades/editar/'],
  ['Novo cliente', '/equipe/mais/clientes/novo/'], ['Cliente', '/equipe/mais/clientes/ver/'], ['Editar cliente', '/equipe/mais/clientes/editar/'],
  ['Novo endereço', '/equipe/mais/clientes/endereco-novo/'], ['Editar endereço', '/equipe/mais/clientes/endereco/'],
  ['Nova pessoa', '/equipe/mais/clientes/pessoa-nova/'], ['Editar pessoa', '/equipe/mais/clientes/pessoa/'],
  ['Novo fornecedor', '/equipe/mais/fornecedores/novo/'], ['Editar fornecedor', '/equipe/mais/fornecedores/editar/'],
  ...DO_FORNECEDOR, ...DO_ACESSO,
  ['Lançar perda', '/equipe/mais/perdas/lancar/'], ['Anular perda', '/equipe/mais/perdas/anular/'], ['Corrigir perda', '/equipe/mais/perdas/corrigir/'], ['Contar produto', '/equipe/mais/estoque/contar/'],
  ['Nova pessoa da equipe', '/equipe/mais/equipe/nova/'], ['Editar pessoa da equipe', '/equipe/mais/equipe/editar/'],
];
// Abertas a partir de Pedidos, só pelo admin.
const DE_PEDIDOS = [
  ['Itens aguardando', '/equipe/pedidos/aguardando/'], ['Resolver item', '/equipe/hoje/item/'], ['Emitir nota', '/equipe/pedidos/emitir/'], ['Somar por produto', '/equipe/pedidos/por-produto/'],
  ['Encomendas', '/equipe/pedidos/encomendas/'], ['Nova encomenda', '/equipe/pedidos/encomendas/nova/'], ['Encomenda', '/equipe/pedidos/encomendas/ver/'],
  ['Preço da encomenda', '/equipe/pedidos/encomendas/preco/'], ['Cancelar encomenda', '/equipe/pedidos/encomendas/cancelar/'],
];
// A partir de Pedidos, para o admin, e de Hoje, para o funcionário.
const PEDIR_PARA = [
  ['Criar pedido', '/equipe/hoje/pedir/'], ['Catálogo', '/equipe/hoje/pedir/catalogo/'], ['Não encontrei o produto', '/equipe/hoje/pedir/escrever/'],
  ['Revisar pedido', '/equipe/hoje/pedir/revisar/'],
];
// A partir de Coleta, pela equipe.
const DE_COLETA = [['Lançar coleta', '/equipe/coleta/lancar/'], ['Anular lançamento', '/equipe/coleta/anular/'], ['Corrigir lançamento', '/equipe/coleta/corrigir/'], ['Envios', '/equipe/envios/']];
// A partir de Entregas, pela equipe.
const DE_ENTREGAS = [['Sair para a rota', '/equipe/entregas/sair/'], ['Entrega', '/equipe/entregas/ver/']];
// A partir de Venda na pedra, pela equipe, e de Vendas do dia, só pelo admin.
const DE_PEDRA = [['Adicionar produto', '/equipe/pedra/produto/'], ['Vendas do dia', '/equipe/pedra/vendas/']];
// A partir de Receber, pela equipe, e o que é só do admin.
const DE_RECEBER = [['Receber do cliente', '/equipe/receber/cliente/'], ['Recebidos', '/equipe/receber/recebidos/']];
const DO_RECEBIDO = [['Pagamento', '/equipe/receber/pagamento/'], ['Usar crédito', '/equipe/receber/credito/'], ['Estornar pagamento', '/equipe/receber/estornar/']];
const ANULAR_VENDA = ['Anular venda', '/equipe/pedra/anular/'];
// A partir de Vendas do dia, e o produto que entra na correção.
const CORRIGIR_VENDA = [['Corrigir venda', '/equipe/pedra/corrigir/'], ['Adicionar produto', '/equipe/pedra/corrigir/produto/']];
// A partir de Coleta, só pelo admin.
const DA_COMPRA = [['Preços da compra', '/equipe/coleta/precos/']];
// A partir de Hoje, só pelo funcionário.
const NOTA_DO_DIA = ['Nota', '/equipe/hoje/nota/'];
// A partir de Notas e de Nota.
const DE_NOTAS = [['Nota', '/equipe/notas/ver/'], ['Editar item', '/equipe/notas/item/'], ['Mudar pedido', '/equipe/notas/pedido/'], ['Cancelar nota', '/equipe/notas/cancelar/']];
const DE_PRECOS = [['Preço do item', '/equipe/mais/precos/item/']];
// Abertas a partir de Catálogo, de Pedidos, de Pedido e de Notas, só pelo cliente.
const DO_PEDIDO = [
  ['Revisar pedido', '/cliente/catalogo/revisar/'], ['Não encontrei o produto', '/cliente/catalogo/escrever/'],
  ['Pedido', '/cliente/pedidos/ver/'], ['Alterar pedido', '/cliente/pedidos/alterar/'], ['Nota', '/cliente/notas/ver/'],
];
// Todas as telas de cada perfil, menos Conta, que é de todos.
const telasDe = (papel) => [...MENUS[papel], ...(papel === 'admin' ? [...DENTRO_DE_MAIS, ...DO_FINANCEIRO, ...CADASTROS, ...DE_PEDIDOS, ...DE_NOTAS, ...DE_PRECOS, ...DA_COMPRA, ANULAR_VENDA, ...CORRIGIR_VENDA, ...DO_RECEBIDO] : []), ...(papel === 'funcionario' ? [NOTA_DO_DIA, VENDA_NA_PEDRA] : []), ...(papel === 'cliente' ? DO_PEDIDO : []), ...(['admin', 'funcionario'].includes(papel) ? [...PEDIR_PARA, ...DE_COLETA, ...DE_ENTREGAS, ...DE_PEDRA, ...DE_RECEBER] : [])];
const alheiasA = (papel) => {
  const minhas = new Set(telasDe(papel).map(([, caminho]) => caminho));
  const todas = Object.keys(MENUS).flatMap(telasDe).map(([, caminho]) => caminho);
  return [...new Set(todas)].filter((caminho) => !minhas.has(caminho));
};
const inicioDe = (papel) => MENUS[papel][0];

const menu = (page) => page.getByRole('navigation', { name: 'Menu' });
const item = (page, nome) => menu(page).getByRole('link', { name: nome, exact: true });
const titulo = (page) => page.getByRole('heading', { level: 1 });
const temMenu = (page, papel) => expect(menu(page).getByRole('link')).toHaveText(MENUS[papel].map(([nome]) => nome));

// A tela aberta, com o título, o endereço e exatamente o menu do perfil.
async function estaNaTela(page, papel, [nome, caminho]) {
  await expect(titulo(page)).toHaveText(nome);
  await expect(page).toHaveURL((url) => url.pathname === caminho);
  await temMenu(page, papel);
}
const estaNoInicio = (page, papel) => estaNaTela(page, papel, inicioDe(papel));

// Anota tudo que aparece a cada quadro desenhado, em todas as páginas do contexto.
async function anotarQuadros(context) {
  const vistos = [];
  await context.exposeBinding('anotar', (_origem, texto) => void vistos.push(texto));
  await context.addInitScript(() => {
    let ultimo;
    const olhar = () => {
      const { body, documentElement } = document;
      const texto = body && getComputedStyle(documentElement).visibility !== 'hidden' ? body.innerText : '';
      if (texto !== ultimo) window.anotar((ultimo = texto));
      requestAnimationFrame(olhar);
    };
    requestAnimationFrame(olhar);
  });
  return vistos;
}

module.exports = {
  MENUS, DENTRO_DE_MAIS, CADASTROS, DO_FORNECEDOR, DO_ACESSO, DO_FINANCEIRO, DE_PEDIDOS, NOTA_DO_DIA, DE_PRECOS, DA_COMPRA, PEDIR_PARA, DE_ENTREGAS, VENDA_NA_PEDRA, DE_PEDRA, ANULAR_VENDA, CORRIGIR_VENDA, DO_PEDIDO, telasDe, alheiasA, inicioDe, menu, item, titulo, temMenu, estaNaTela, estaNoInicio, anotarQuadros,
};

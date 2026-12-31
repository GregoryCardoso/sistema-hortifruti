const { Router } = require('express');
const catalogoRoutes = require('./catalogoRoutes');
const clienteRoutes = require('./clienteRoutes');
const coletaRoutes = require('./coletaRoutes');
const compraRoutes = require('./compraRoutes');
const configuracaoRoutes = require('./configuracaoRoutes');
const conviteRoutes = require('./conviteRoutes');
const encomendaRoutes = require('./encomendaRoutes');
const entregaRoutes = require('./entregaRoutes');
const estoqueRoutes = require('./estoqueRoutes');
const financeiroRoutes = require('./financeiroRoutes');
const fornecedorRoutes = require('./fornecedorRoutes');
const fotoRoutes = require('./fotoRoutes');
const healthRoutes = require('./healthRoutes');
const inicioRoutes = require('./inicioRoutes');
const minhasEntregasRoutes = require('./minhasEntregasRoutes');
const minhasNotasRoutes = require('./minhasNotasRoutes');
const notaRoutes = require('./notaRoutes');
const opcoesDeEntregaRoutes = require('./opcoesDeEntregaRoutes');
const itemAguardandoRoutes = require('./itemAguardandoRoutes');
const pagamentoRoutes = require('./pagamentoRoutes');
const painelRoutes = require('./painelRoutes');
const pedidoRoutes = require('./pedidoRoutes');
const pedirParaRoutes = require('./pedirParaRoutes');
const perdaRoutes = require('./perdaRoutes');
const perfilRoutes = require('./perfilRoutes');
const precoRoutes = require('./precoRoutes');
const produtoRoutes = require('./produtoRoutes');
const receberRoutes = require('./receberRoutes');
const sessaoRoutes = require('./sessaoRoutes');
const unidadeRoutes = require('./unidadeRoutes');
const vendaPedraRoutes = require('./vendaPedraRoutes');

// Toda rota da API passa por aqui. Quem pode usar cada uma é o primeiro da linha, no arquivo dela.
const ROTAS = [
  ['/health', healthRoutes],
  ['/sessao', sessaoRoutes],
  ['/convites', conviteRoutes],
  ['/perfis', perfilRoutes],
  ['/clientes', clienteRoutes],
  ['/fornecedores', fornecedorRoutes],
  ['/configuracoes', configuracaoRoutes],
  ['/unidades', unidadeRoutes],
  ['/produtos', produtoRoutes],
  ['/fotos', fotoRoutes],
  ['/catalogo', catalogoRoutes],
  ['/inicio', inicioRoutes],
  ['/opcoes-de-entrega', opcoesDeEntregaRoutes],
  ['/pedidos', pedidoRoutes],
  ['/pedir-para', pedirParaRoutes],
  ['/notas', notaRoutes],
  ['/minhas-notas', minhasNotasRoutes],
  ['/minhas-entregas', minhasEntregasRoutes],
  ['/painel', painelRoutes],
  ['/entregas', entregaRoutes],
  ['/receber', receberRoutes],
  ['/pagamentos', pagamentoRoutes],
  ['/vendas-pedra', vendaPedraRoutes],
  ['/coleta', coletaRoutes],
  ['/encomendas', encomendaRoutes],
  ['/compras', compraRoutes],
  ['/perdas', perdaRoutes],
  ['/estoque', estoqueRoutes],
  ['/financeiro', financeiroRoutes],
  ['/itens-aguardando', itemAguardandoRoutes],
  ['/precos', precoRoutes],
];

const router = Router();
for (const [caminho, rotas] of ROTAS) router.use(caminho, rotas);

module.exports = router;
module.exports.ROTAS = ROTAS;

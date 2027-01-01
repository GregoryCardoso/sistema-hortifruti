import {
  CalendarDays,
  Carrot,
  ClipboardList,
  HandCoins,
  House,
  Menu,
  ReceiptText,
  ShoppingBasket,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import type { LinhaPorProduto, Papel } from '@/types/api';

export const CATALOGO = '/cliente/catalogo/';
export const REVISAR = '/cliente/catalogo/revisar/';
export const ESCREVER_ITEM = '/cliente/catalogo/escrever/';
export const PEDIDOS = '/cliente/pedidos/';
const PEDIDO_ABERTO = `${PEDIDOS}ver/`;
const ALTERAR_PEDIDO = `${PEDIDOS}alterar/`;
export const MINHAS_NOTAS = '/cliente/notas/';
const MINHA_NOTA = `${MINHAS_NOTAS}ver/`;
export const MINHAS_ENTREGAS = '/fornecedor/entregas/';
export const PEDIDOS_PENDENTES = '/equipe/pedidos/';
export const AGUARDANDO = `${PEDIDOS_PENDENTES}aguardando/`;
export const POR_PRODUTO = `${PEDIDOS_PENDENTES}por-produto/`;
export const ENCOMENDAS = `${PEDIDOS_PENDENTES}encomendas/`;
export const NOVA_ENCOMENDA = `${ENCOMENDAS}nova/`;
const ENCOMENDA_ABERTA = `${ENCOMENDAS}ver/`;
const PRECO_DA_ENCOMENDA = `${ENCOMENDAS}preco/`;
const CANCELAR_ENCOMENDA = `${ENCOMENDAS}cancelar/`;
const EMITIR_NOTA = `${PEDIDOS_PENDENTES}emitir/`;
export const HOJE = '/equipe/hoje/';
const RESOLVER_ITEM = `${HOJE}item/`;
const NOTA_DO_DIA = `${HOJE}nota/`;
export const PEDIR_PARA = `${HOJE}pedir/`;
const CATALOGO_DO_CLIENTE = `${PEDIR_PARA}catalogo/`;
const ESCREVER_PARA = `${PEDIR_PARA}escrever/`;
const REVISAR_PARA = `${PEDIR_PARA}revisar/`;
export const COLETA = '/equipe/coleta/';
const LANCAR_COLETA = `${COLETA}lancar/`;
const ANULAR_LANCAMENTO = `${COLETA}anular/`;
const CORRIGIR_LANCAMENTO = `${COLETA}corrigir/`;
export const PRECOS_DA_COMPRA = `${COLETA}precos/`;
export const ENVIOS = '/equipe/envios/';
export const ENTREGAS = '/equipe/entregas/';
export const SAIR_PARA_A_ROTA = `${ENTREGAS}sair/`;
const ENTREGA_ABERTA = `${ENTREGAS}ver/`;
export const NOTAS = '/equipe/notas/';
export const NOTA_ABERTA = `${NOTAS}ver/`;
const EDITAR_ITEM = `${NOTAS}item/`;
const CANCELAR_NOTA = `${NOTAS}cancelar/`;
const MUDAR_PEDIDO = `${NOTAS}pedido/`;
export const MAIS = '/equipe/mais/';
export const PRODUTOS = '/equipe/mais/produtos/';
export const UNIDADES = '/equipe/mais/unidades/';
export const PRECOS = '/equipe/mais/precos/';
const PRECO_DO_ITEM = `${PRECOS}item/`;
export const CLIENTES = '/equipe/mais/clientes/';
export const FORNECEDORES = '/equipe/mais/fornecedores/';
export const PERDAS = '/equipe/mais/perdas/';
export const LANCAR_PERDA = `${PERDAS}lancar/`;
const ANULAR_PERDA = `${PERDAS}anular/`;
const CORRIGIR_PERDA = `${PERDAS}corrigir/`;
export const ESTOQUE = '/equipe/mais/estoque/';
export const CONTAR_PRODUTO = `${ESTOQUE}contar/`;
export const PESSOAS_DA_EQUIPE = '/equipe/mais/equipe/';
const CLIENTE_ABERTO = `${CLIENTES}ver/`;
const FORNECEDOR_ABERTO = `${FORNECEDORES}ver/`;
const ACESSO_DO_FORNECEDOR = `${FORNECEDORES}pessoas/`;
const NOVA_PESSOA_DO_FORNECEDOR = `${FORNECEDORES}pessoa-nova/`;
const PESSOA_DO_FORNECEDOR = `${FORNECEDORES}pessoa/`;
const EDITAR_FORNECEDOR = `${FORNECEDORES}editar/`;
export const RECEBER = '/equipe/receber/';
const RECEBER_DO_CLIENTE = `${RECEBER}cliente/`;
export const RECEBIDOS = `${RECEBER}recebidos/`;
const PAGAMENTO_ABERTO = `${RECEBER}pagamento/`;
const USAR_CREDITO = `${RECEBER}credito/`;
const ESTORNAR_RECEBIDO = `${RECEBER}estornar/`;
export const PEDRA = '/equipe/pedra/';
export const PRODUTO_DA_PEDRA = `${PEDRA}produto/`;
export const VENDAS_DA_PEDRA = `${PEDRA}vendas/`;
const ANULAR_VENDA = `${PEDRA}anular/`;
const CORRIGIR_VENDA = `${PEDRA}corrigir/`;
const PRODUTO_DA_CORRECAO = `${CORRIGIR_VENDA}produto/`;
export const FINANCEIRO = '/equipe/mais/financeiro/';
export const A_RECEBER = `${FINANCEIRO}a-receber/`;
export const A_PAGAR = `${FINANCEIRO}a-pagar/`;
export const LANCAMENTOS = `${FINANCEIRO}lancamentos/`;
export const LANCAR_NO_FINANCEIRO = `${FINANCEIRO}lancar/`;
const LANCAMENTO_ABERTO = `${FINANCEIRO}lancamento/`;
const ANULAR_NO_FINANCEIRO = `${FINANCEIRO}anular/`;
const EXPORTAR_MES = `${FINANCEIRO}exportar/`;
export const RECEBIDO_POR_PESSOA = `${FINANCEIRO}recebido/`;
export const MAIS_VENDIDOS = `${FINANCEIRO}mais-vendidos/`;
const PAGAR_FORNECEDOR = `${FORNECEDORES}pagar/`;
const ESTORNAR_PAGAMENTO = `${FORNECEDORES}estornar/`;

// `Icone` põe a tela no menu de quem pode vê-la. `dentroDe` é a tela que leva até ela, para onde o "Voltar" vai: ver `telaDeCima`.
// `senao` é a tela de cima para quem não vê a de `dentroDe`. Sem ele, vale a inicial.
// `noMenuDe` limita o menu a esses papéis: para os outros, a tela fica dentro de `dentroDe`.
// `voltarCom` é o nome, no endereço, do id que a tela de `dentroDe` precisa receber de volta. Se houver `data`, ela vai junto.
export type Tela = { caminho: string; titulo: string; papeis: Papel[]; Icone?: LucideIcon; dentroDe?: string; senao?: string; voltarCom?: string; noMenuDe?: Papel[] };

const CLIENTE: Papel[] = ['cliente'];
const FORNECEDOR: Papel[] = ['fornecedor'];
const EQUIPE: Papel[] = ['admin', 'funcionario'];
const FUNCIONARIO: Papel[] = ['funcionario'];
const ADMIN: Papel[] = ['admin'];

// Quem vê qual tela, na ordem dos menus. Tela fora daqui não abre para ninguém.
// É só o que aparece: quem protege os dados é a API.
export const TELAS: Tela[] = [
  { caminho: '/cliente/inicio/', titulo: 'Início', papeis: CLIENTE, Icone: House },
  { caminho: CATALOGO, titulo: 'Catálogo', papeis: CLIENTE, Icone: Carrot },
  { caminho: REVISAR, titulo: 'Revisar pedido', papeis: CLIENTE, dentroDe: CATALOGO },
  { caminho: ESCREVER_ITEM, titulo: 'Não encontrei o produto', papeis: CLIENTE, dentroDe: CATALOGO },
  { caminho: PEDIDOS, titulo: 'Pedidos', papeis: CLIENTE, Icone: ShoppingBasket },
  { caminho: PEDIDO_ABERTO, titulo: 'Pedido', papeis: CLIENTE, dentroDe: PEDIDOS },
  { caminho: ALTERAR_PEDIDO, titulo: 'Alterar pedido', papeis: CLIENTE, dentroDe: PEDIDO_ABERTO, voltarCom: 'pedido' },
  { caminho: MINHAS_NOTAS, titulo: 'Notas', papeis: CLIENTE, Icone: ReceiptText },
  { caminho: MINHA_NOTA, titulo: 'Nota', papeis: CLIENTE, dentroDe: MINHAS_NOTAS },
  { caminho: MINHAS_ENTREGAS, titulo: 'Minhas entregas', papeis: FORNECEDOR, Icone: Truck },
  { caminho: PEDIDOS_PENDENTES, titulo: 'Pedidos', papeis: ADMIN, Icone: ShoppingBasket },
  { caminho: AGUARDANDO, titulo: 'Itens aguardando', papeis: ADMIN, dentroDe: PEDIDOS_PENDENTES },
  { caminho: POR_PRODUTO, titulo: 'Somar por produto', papeis: ADMIN, dentroDe: PEDIDOS_PENDENTES },
  { caminho: EMITIR_NOTA, titulo: 'Emitir nota', papeis: ADMIN, dentroDe: PEDIDOS_PENDENTES },
  { caminho: ENCOMENDAS, titulo: 'Encomendas', papeis: ADMIN, dentroDe: PEDIDOS_PENDENTES },
  { caminho: NOVA_ENCOMENDA, titulo: 'Nova encomenda', papeis: ADMIN, dentroDe: ENCOMENDAS },
  { caminho: ENCOMENDA_ABERTA, titulo: 'Encomenda', papeis: ADMIN, dentroDe: ENCOMENDAS },
  { caminho: PRECO_DA_ENCOMENDA, titulo: 'Preço da encomenda', papeis: ADMIN, dentroDe: ENCOMENDA_ABERTA, voltarCom: 'encomenda' },
  { caminho: CANCELAR_ENCOMENDA, titulo: 'Cancelar encomenda', papeis: ADMIN, dentroDe: ENCOMENDA_ABERTA, voltarCom: 'encomenda' },
  { caminho: HOJE, titulo: 'Hoje', papeis: FUNCIONARIO, Icone: CalendarDays },
  // Continua no endereço antigo, como as de criar pedido: há link guardado.
  { caminho: RESOLVER_ITEM, titulo: 'Resolver item', papeis: ADMIN, dentroDe: AGUARDANDO },
  // A do admin é a de Notas, com as ações.
  { caminho: NOTA_DO_DIA, titulo: 'Nota', papeis: FUNCIONARIO, dentroDe: HOJE },
  // Para o admin, dentro de Pedidos: ele não vê Hoje.
  { caminho: PEDIR_PARA, titulo: 'Criar pedido', papeis: EQUIPE, dentroDe: HOJE },
  { caminho: CATALOGO_DO_CLIENTE, titulo: 'Catálogo', papeis: EQUIPE, dentroDe: PEDIR_PARA },
  { caminho: ESCREVER_PARA, titulo: 'Não encontrei o produto', papeis: EQUIPE, dentroDe: CATALOGO_DO_CLIENTE, voltarCom: 'cliente' },
  { caminho: REVISAR_PARA, titulo: 'Revisar pedido', papeis: EQUIPE, dentroDe: CATALOGO_DO_CLIENTE, voltarCom: 'cliente' },
  { caminho: COLETA, titulo: 'Coleta', papeis: EQUIPE, Icone: ClipboardList },
  { caminho: LANCAR_COLETA, titulo: 'Lançar coleta', papeis: EQUIPE, dentroDe: COLETA },
  { caminho: ANULAR_LANCAMENTO, titulo: 'Anular lançamento', papeis: EQUIPE, dentroDe: LANCAR_COLETA, voltarCom: 'lancamento' },
  { caminho: CORRIGIR_LANCAMENTO, titulo: 'Corrigir lançamento', papeis: EQUIPE, dentroDe: LANCAR_COLETA, voltarCom: 'lancamento' },
  { caminho: PRECOS_DA_COMPRA, titulo: 'Preços da compra', papeis: ADMIN, dentroDe: COLETA },
  // O que ainda não saiu do aparelho. Quem leva a ela é a faixa, em qualquer tela.
  { caminho: ENVIOS, titulo: 'Envios', papeis: EQUIPE, dentroDe: COLETA },
  { caminho: ENTREGAS, titulo: 'Entregas', papeis: EQUIPE, Icone: Truck },
  { caminho: SAIR_PARA_A_ROTA, titulo: 'Sair para a rota', papeis: EQUIPE, dentroDe: ENTREGAS },
  { caminho: ENTREGA_ABERTA, titulo: 'Entrega', papeis: EQUIPE, dentroDe: ENTREGAS },
  { caminho: NOTAS, titulo: 'Notas', papeis: ADMIN, Icone: ReceiptText },
  { caminho: NOTA_ABERTA, titulo: 'Nota', papeis: ADMIN, dentroDe: NOTAS },
  { caminho: EDITAR_ITEM, titulo: 'Editar item', papeis: ADMIN, dentroDe: NOTA_ABERTA, voltarCom: 'nota' },
  { caminho: MUDAR_PEDIDO, titulo: 'Mudar pedido', papeis: ADMIN, dentroDe: NOTA_ABERTA, voltarCom: 'nota' },
  { caminho: CANCELAR_NOTA, titulo: 'Cancelar nota', papeis: ADMIN, dentroDe: NOTA_ABERTA, voltarCom: 'nota' },
  { caminho: RECEBER_DO_CLIENTE, titulo: 'Receber do cliente', papeis: EQUIPE, dentroDe: RECEBER },
  { caminho: RECEBIDOS, titulo: 'Recebidos', papeis: EQUIPE, dentroDe: RECEBER },
  { caminho: PAGAMENTO_ABERTO, titulo: 'Pagamento', papeis: ADMIN, dentroDe: RECEBIDOS },
  { caminho: USAR_CREDITO, titulo: 'Usar crédito', papeis: ADMIN, dentroDe: RECEBER },
  { caminho: ESTORNAR_RECEBIDO, titulo: 'Estornar pagamento', papeis: ADMIN, dentroDe: PAGAMENTO_ABERTO, voltarCom: 'pagamento' },
  { caminho: MAIS, titulo: 'Mais', papeis: ADMIN, Icone: Menu },
  { caminho: FINANCEIRO, titulo: 'Financeiro', papeis: ADMIN, dentroDe: MAIS },
  { caminho: A_RECEBER, titulo: 'A receber', papeis: ADMIN, dentroDe: FINANCEIRO },
  { caminho: A_PAGAR, titulo: 'A pagar', papeis: ADMIN, dentroDe: FINANCEIRO },
  { caminho: LANCAMENTOS, titulo: 'Lançamentos', papeis: ADMIN, dentroDe: FINANCEIRO },
  { caminho: LANCAR_NO_FINANCEIRO, titulo: 'Lançar', papeis: ADMIN, dentroDe: LANCAMENTOS },
  { caminho: LANCAMENTO_ABERTO, titulo: 'Lançamento', papeis: ADMIN, dentroDe: LANCAMENTOS },
  { caminho: ANULAR_NO_FINANCEIRO, titulo: 'Anular lançamento financeiro', papeis: ADMIN, dentroDe: LANCAMENTO_ABERTO, voltarCom: 'lancamento' },
  { caminho: EXPORTAR_MES, titulo: 'Exportar mês', papeis: ADMIN, dentroDe: FINANCEIRO },
  { caminho: RECEBIDO_POR_PESSOA, titulo: 'Recebido por pessoa', papeis: ADMIN, dentroDe: FINANCEIRO },
  { caminho: MAIS_VENDIDOS, titulo: 'Mais vendidos', papeis: ADMIN, dentroDe: FINANCEIRO },
  // O funcionário chega por Receber.
  { caminho: PEDRA, titulo: 'Venda na pedra', papeis: EQUIPE, dentroDe: MAIS, senao: RECEBER },
  { caminho: RECEBER, titulo: 'Receber', papeis: EQUIPE, Icone: HandCoins, noMenuDe: FUNCIONARIO, dentroDe: MAIS },
  { caminho: PRODUTO_DA_PEDRA, titulo: 'Adicionar produto', papeis: EQUIPE, dentroDe: PEDRA },
  { caminho: VENDAS_DA_PEDRA, titulo: 'Vendas do dia', papeis: EQUIPE, dentroDe: PEDRA },
  { caminho: ANULAR_VENDA, titulo: 'Anular venda', papeis: ADMIN, dentroDe: VENDAS_DA_PEDRA },
  { caminho: CORRIGIR_VENDA, titulo: 'Corrigir venda', papeis: ADMIN, dentroDe: VENDAS_DA_PEDRA },
  { caminho: PRODUTO_DA_CORRECAO, titulo: 'Adicionar produto', papeis: ADMIN, dentroDe: CORRIGIR_VENDA, voltarCom: 'venda' },
  { caminho: PRODUTOS, titulo: 'Produtos', papeis: ADMIN, dentroDe: MAIS },
  { caminho: `${PRODUTOS}novo/`, titulo: 'Novo produto', papeis: ADMIN, dentroDe: PRODUTOS },
  { caminho: `${PRODUTOS}editar/`, titulo: 'Editar produto', papeis: ADMIN, dentroDe: PRODUTOS },
  { caminho: UNIDADES, titulo: 'Unidades', papeis: ADMIN, dentroDe: MAIS },
  { caminho: `${UNIDADES}nova/`, titulo: 'Nova unidade', papeis: ADMIN, dentroDe: UNIDADES },
  { caminho: `${UNIDADES}editar/`, titulo: 'Editar unidade', papeis: ADMIN, dentroDe: UNIDADES },
  { caminho: PRECOS, titulo: 'Preços do dia', papeis: ADMIN, dentroDe: MAIS },
  { caminho: PRECO_DO_ITEM, titulo: 'Preço do item', papeis: ADMIN, dentroDe: PRECOS },
  { caminho: CLIENTES, titulo: 'Clientes', papeis: ADMIN, dentroDe: MAIS },
  { caminho: `${CLIENTES}novo/`, titulo: 'Novo cliente', papeis: ADMIN, dentroDe: CLIENTES },
  { caminho: CLIENTE_ABERTO, titulo: 'Cliente', papeis: ADMIN, dentroDe: CLIENTES },
  { caminho: `${CLIENTES}editar/`, titulo: 'Editar cliente', papeis: ADMIN, dentroDe: CLIENTE_ABERTO, voltarCom: 'cliente' },
  { caminho: `${CLIENTES}endereco-novo/`, titulo: 'Novo endereço', papeis: ADMIN, dentroDe: CLIENTE_ABERTO, voltarCom: 'cliente' },
  { caminho: `${CLIENTES}endereco/`, titulo: 'Editar endereço', papeis: ADMIN, dentroDe: CLIENTE_ABERTO, voltarCom: 'cliente' },
  { caminho: `${CLIENTES}pessoa-nova/`, titulo: 'Nova pessoa', papeis: ADMIN, dentroDe: CLIENTE_ABERTO, voltarCom: 'cliente' },
  { caminho: `${CLIENTES}pessoa/`, titulo: 'Editar pessoa', papeis: ADMIN, dentroDe: CLIENTE_ABERTO, voltarCom: 'cliente' },
  { caminho: FORNECEDORES, titulo: 'Fornecedores', papeis: ADMIN, dentroDe: MAIS },
  { caminho: `${FORNECEDORES}novo/`, titulo: 'Novo fornecedor', papeis: ADMIN, dentroDe: FORNECEDORES },
  { caminho: FORNECEDOR_ABERTO, titulo: 'Fornecedor', papeis: ADMIN, dentroDe: FORNECEDORES },
  { caminho: EDITAR_FORNECEDOR, titulo: 'Editar fornecedor', papeis: ADMIN, dentroDe: FORNECEDOR_ABERTO, voltarCom: 'fornecedor' },
  { caminho: ACESSO_DO_FORNECEDOR, titulo: 'Acesso do fornecedor', papeis: ADMIN, dentroDe: FORNECEDOR_ABERTO, voltarCom: 'id' },
  { caminho: NOVA_PESSOA_DO_FORNECEDOR, titulo: 'Nova pessoa', papeis: ADMIN, dentroDe: ACESSO_DO_FORNECEDOR, voltarCom: 'fornecedor' },
  { caminho: PESSOA_DO_FORNECEDOR, titulo: 'Editar pessoa', papeis: ADMIN, dentroDe: ACESSO_DO_FORNECEDOR, voltarCom: 'fornecedor' },
  { caminho: PAGAR_FORNECEDOR, titulo: 'Lançar pagamento', papeis: ADMIN, dentroDe: FORNECEDOR_ABERTO, voltarCom: 'fornecedor' },
  { caminho: ESTORNAR_PAGAMENTO, titulo: 'Estornar pagamento', papeis: ADMIN, dentroDe: FORNECEDOR_ABERTO, voltarCom: 'fornecedor' },
  { caminho: PERDAS, titulo: 'Perdas', papeis: ADMIN, dentroDe: MAIS },
  { caminho: LANCAR_PERDA, titulo: 'Lançar perda', papeis: ADMIN, dentroDe: PERDAS },
  { caminho: ANULAR_PERDA, titulo: 'Anular perda', papeis: ADMIN, dentroDe: PERDAS },
  { caminho: CORRIGIR_PERDA, titulo: 'Corrigir perda', papeis: ADMIN, dentroDe: PERDAS },
  { caminho: ESTOQUE, titulo: 'Estoque', papeis: ADMIN, dentroDe: MAIS },
  { caminho: CONTAR_PRODUTO, titulo: 'Contar produto', papeis: ADMIN, dentroDe: ESTOQUE },
  { caminho: PESSOAS_DA_EQUIPE, titulo: 'Equipe', papeis: ADMIN, dentroDe: MAIS },
  { caminho: `${PESSOAS_DA_EQUIPE}nova/`, titulo: 'Nova pessoa da equipe', papeis: ADMIN, dentroDe: PESSOAS_DA_EQUIPE },
  { caminho: `${PESSOAS_DA_EQUIPE}editar/`, titulo: 'Editar pessoa da equipe', papeis: ADMIN, dentroDe: PESSOAS_DA_EQUIPE },
  { caminho: '/equipe/mais/configuracoes/', titulo: 'Configurações', papeis: ADMIN, dentroDe: MAIS },
  { caminho: '/conta/', titulo: 'Conta', papeis: ['admin', 'funcionario', 'cliente', 'fornecedor'] },
];

export const verPedido = (id: string): string => `${PEDIDO_ABERTO}?id=${encodeURIComponent(id)}`;
export const telaDeAlterar = (id: string): string => `${ALTERAR_PEDIDO}?pedido=${encodeURIComponent(id)}`;
export const telaDaMinhaNota = (id: string): string => `${MINHA_NOTA}?id=${encodeURIComponent(id)}`;
export const telaDeResolver = (id: string): string => `${RESOLVER_ITEM}?id=${encodeURIComponent(id)}`;
export const telaDaNotaDoDia = (id: string): string => `${NOTA_DO_DIA}?id=${encodeURIComponent(id)}`;
export const telaDePedirPara = (cliente: string): string => `${CATALOGO_DO_CLIENTE}?id=${encodeURIComponent(cliente)}`;
export const telaDeEscreverPara = (cliente: string): string => `${ESCREVER_PARA}?cliente=${encodeURIComponent(cliente)}`;
export const telaDeRevisarPara = (cliente: string): string => `${REVISAR_PARA}?cliente=${encodeURIComponent(cliente)}`;
export const telaDoPreco = (id: string): string => `${PRECO_DO_ITEM}?id=${encodeURIComponent(id)}`;
export const telaDaEntrega = (id: string): string => `${ENTREGA_ABERTA}?id=${encodeURIComponent(id)}`;
export const verNota = (id: string): string => `${NOTA_ABERTA}?id=${encodeURIComponent(id)}`;
export const telaDeEmitir = (id: string): string => `${EMITIR_NOTA}?id=${encodeURIComponent(id)}`;
export const telaDeEditarItem = (nota: string, id: string): string => `${EDITAR_ITEM}?nota=${encodeURIComponent(nota)}&id=${encodeURIComponent(id)}`;
export const telaDeMudarPedido = (nota: string, id: string): string => `${MUDAR_PEDIDO}?nota=${encodeURIComponent(nota)}&id=${encodeURIComponent(id)}`;
export const telaDeCancelarNota = (nota: string): string => `${CANCELAR_NOTA}?nota=${encodeURIComponent(nota)}`;
// Com um lançamento, já abre no produto dele. É o que "Voltar" de Anular devolve.
// `dia` é o da lista em que o lançamento foi visto: depois da meia-noite, "hoje" já é outra lista.
export const telaDeLancar = (visto?: { lancamento: string; dia: string }): string => (visto ? `${LANCAR_COLETA}?id=${encodeURIComponent(visto.lancamento)}&data=${visto.dia}` : LANCAR_COLETA);
export const telaDeAnular = (lancamento: string, dia: string): string => `${ANULAR_LANCAMENTO}?lancamento=${encodeURIComponent(lancamento)}&data=${dia}`;
export const telaDeCorrigir = (lancamento: string, dia: string): string => `${CORRIGIR_LANCAMENTO}?lancamento=${encodeURIComponent(lancamento)}&data=${dia}`;
export const verEncomenda = (id: string): string => `${ENCOMENDA_ABERTA}?id=${encodeURIComponent(id)}`;
export const telaDoPrecoDaEncomenda = (id: string): string => `${PRECO_DA_ENCOMENDA}?encomenda=${encodeURIComponent(id)}`;
export const telaDeCancelarEncomenda = (id: string): string => `${CANCELAR_ENCOMENDA}?encomenda=${encodeURIComponent(id)}`;
// Já com o produto de Somar por produto. O escrito à mão vai pelo nome e pela unidade.
type QualProduto = Pick<LinhaPorProduto, 'tipo' | 'id' | 'nome' | 'unidadeId'>;
const comProduto = (tela: string, { tipo, id, nome, unidadeId }: QualProduto): string => `${tela}?${new URLSearchParams(tipo === 'produto' ? { produto: id } : { nome, unidade: unidadeId })}`;
export const telaDeEncomendar = (produto: QualProduto): string => comProduto(NOVA_ENCOMENDA, produto);
export const telaDeContar = (produto: QualProduto): string => comProduto(CONTAR_PRODUTO, produto);
export const verFornecedor = (id: string): string => `${FORNECEDOR_ABERTO}?id=${encodeURIComponent(id)}`;
export const telaDeEditarFornecedor = (id: string): string => `${EDITAR_FORNECEDOR}?fornecedor=${encodeURIComponent(id)}`;
export const telaDoAcesso = (fornecedor: string): string => `${ACESSO_DO_FORNECEDOR}?id=${encodeURIComponent(fornecedor)}`;
export const telaDeNovaPessoaDoFornecedor = (fornecedor: string): string => `${NOVA_PESSOA_DO_FORNECEDOR}?fornecedor=${encodeURIComponent(fornecedor)}`;
export const telaDaPessoaDoFornecedor = (fornecedor: string, id: string): string => `${PESSOA_DO_FORNECEDOR}?fornecedor=${encodeURIComponent(fornecedor)}&id=${encodeURIComponent(id)}`;
export const telaDePagar = (fornecedor: string): string => `${PAGAR_FORNECEDOR}?fornecedor=${encodeURIComponent(fornecedor)}`;
// `mes` é o da lista em que o pagamento foi visto: a conta traz os pagamentos de um mês por vez.
export const telaDeEstornar = (fornecedor: string, pagamento: string, mes: string): string =>
  `${ESTORNAR_PAGAMENTO}?fornecedor=${encodeURIComponent(fornecedor)}&pagamento=${encodeURIComponent(pagamento)}&mes=${mes}`;
// `mes` é AAAA-MM.
export const telaDeExportar = (mes: string): string => `${EXPORTAR_MES}?mes=${mes}`;
export const telaDeReceber = (cliente: string): string => `${RECEBER_DO_CLIENTE}?id=${encodeURIComponent(cliente)}`;
// Já com a nota marcada.
export const telaDeReceberNota = (nota: string): string => `${RECEBER_DO_CLIENTE}?nota=${encodeURIComponent(nota)}`;
export const verPagamento = (id: string): string => `${PAGAMENTO_ABERTO}?id=${encodeURIComponent(id)}`;
export const telaDoCredito = (cliente: string): string => `${USAR_CREDITO}?cliente=${encodeURIComponent(cliente)}`;
export const telaDeEstornarRecebido = (pagamento: string): string => `${ESTORNAR_RECEBIDO}?pagamento=${encodeURIComponent(pagamento)}`;
// `dia` é o da lista em que a venda foi vista.
export const telaDeAnularVenda = (venda: string, dia: string): string => `${ANULAR_VENDA}?venda=${encodeURIComponent(venda)}&data=${dia}`;
export const telaDeCorrigirVenda = (venda: string, dia: string): string => `${CORRIGIR_VENDA}?venda=${encodeURIComponent(venda)}&data=${dia}`;
export const telaDoProdutoDaCorrecao = (venda: string, dia: string): string => `${PRODUTO_DA_CORRECAO}?venda=${encodeURIComponent(venda)}&data=${dia}`;
export const telaDeAnularPerda = (id: string): string => `${ANULAR_PERDA}?id=${encodeURIComponent(id)}`;
export const telaDeCorrigirPerda = (id: string): string => `${CORRIGIR_PERDA}?id=${encodeURIComponent(id)}`;
export const verLancamento = (id: string): string => `${LANCAMENTO_ABERTO}?id=${encodeURIComponent(id)}`;
export const telaDeAnularNoFinanceiro = (id: string): string => `${ANULAR_NO_FINANCEIRO}?lancamento=${encodeURIComponent(id)}`;
export const verCliente = (id: string): string => `${CLIENTE_ABERTO}?id=${encodeURIComponent(id)}`;

// Aceita o endereço com ou sem a barra do fim.
export function telaDe(caminho: string): Tela | undefined {
  const comBarra = caminho.endsWith('/') ? caminho : `${caminho}/`;
  return TELAS.find((tela) => tela.caminho === comBarra);
}

export function podeVer(papel: Papel, tela: Tela | undefined): tela is Tela {
  return tela !== undefined && tela.papeis.includes(papel);
}

export type ItemDoMenu = Tela & { Icone: LucideIcon };

const estaNoMenu = (papel: Papel, { Icone, noMenuDe }: Tela): boolean => Icone !== undefined && (noMenuDe?.includes(papel) ?? true);

export function menuDe(papel: Papel): ItemDoMenu[] {
  return TELAS.filter((tela): tela is ItemDoMenu => podeVer(papel, tela) && estaNoMenu(papel, tela));
}

export function telaInicial(papel: Papel): string {
  return menuDe(papel)[0].caminho;
}

// A tela que leva até esta. Se a pessoa não vê a de cima, vale `senao` ou a inicial dela.
export function telaDeCima(papel: Papel, tela: Tela): string | undefined {
  const { dentroDe, senao } = tela;
  if (!dentroDe || estaNoMenu(papel, tela)) return undefined;
  return podeVer(papel, telaDe(dentroDe)) ? dentroDe : (senao ?? telaInicial(papel));
}

// O item do menu a que a tela pertence. Conta não tem nenhum.
export function noMenu(papel: Papel, tela: Tela): string | undefined {
  if (estaNoMenu(papel, tela)) return tela.caminho;
  const deCima = telaDe(telaDeCima(papel, tela) ?? '');
  return deCima && noMenu(papel, deCima);
}

// `voltar` vem do endereço, que qualquer um pode montar. Só serve se for uma tela daqui; o resto vira `/`.
export function destinoSeguro(texto: string | null): string {
  try {
    const url = new URL(texto ?? '', window.location.origin);
    const tela = url.origin === window.location.origin ? telaDe(url.pathname) : undefined;
    return tela ? `${tela.caminho}${url.search}` : '/';
  } catch {
    return '/';
  }
}

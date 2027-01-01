export type ApiSuccess<T> = { success: true; data: T };
export type ApiFailure = { success: false; error: { code: string; message: string; field?: string } };

export type Papel = 'admin' | 'funcionario' | 'cliente' | 'fornecedor';
export type Usuario = { id: string; nome: string; papel: Papel };
export type Sessao = { usuario: Usuario | null };
// `aceitaFracao`: aceita quantidade quebrada, como 2,5. Só a Kg (RN57).
export type Unidade = { id: string; nome: string; ativo: boolean; aceitaFracao: boolean };
export type UnidadeDoProduto = { unidadeId: string; nome: string; conteudo: string | null; principal: boolean; ativa: boolean };
export type Produto = {
  id: string;
  nome: string;
  categoria: string | null;
  fotoUrl: string | null;
  disponivel: boolean;
  ativo: boolean;
  versao: number;
  unidades: UnidadeDoProduto[];
};
export type DadosDoProduto = {
  nome: string;
  categoria: string;
  disponivel: boolean;
  unidades: { unidadeId: string; conteudo: string; principal: boolean }[];
};
// O que o cliente vê para pedir. `precoCentavos` vazio é "Preço a confirmar".
export type UnidadeDoCatalogo = { produtoUnidadeId: string; nome: string; conteudo: string | null; aceitaFracao: boolean; precoCentavos: number | null };
export type ProdutoDoCatalogo = {
  id: string;
  nome: string;
  categoria: string | null;
  fotoUrl: string | null;
  disponivel: boolean;
  unidades: UnidadeDoCatalogo[];
};
// Para o item escrito à mão: só as ativas.
export type UnidadeParaPedir = Pick<Unidade, 'id' | 'nome' | 'aceitaFracao'>;
// `pedirAte` é o instante em que o horário de pedir acaba.
export type OpcoesDeEntrega = {
  datas: { data: string; pedirAte: string }[];
  enderecos: { id: string; descricao: string; referencia: string | null }[];
};
// As da equipe não têm horário limite: vão de hoje até 14 dias, sempre em ordem.
export type OpcoesDoPedido = Omit<OpcoesDeEntrega, 'datas'> & { datas: { data: string; pedirAte?: string }[] };
// Quem a equipe pode escolher: só os ativos.
export type ClienteParaPedir = { id: string; nome: string };
export type CatalogoDoCliente = { cliente: ClienteParaPedir; produtos: ProdutoDoCatalogo[] };
// `reabriu`: a nota estava emitida e voltou para aberta (RN05).
export type PedidoDaEquipe = { pedidoId: string; notaId: string; notaNumero: number; dataEntrega: string; reabriu: boolean; repetido: boolean };
// `precoCentavos` é o que a pessoa viu: a API só compara, nunca grava.
export type DadosDoPedido = {
  id: string;
  dataEntrega: string;
  enderecoId: string;
  observacao: string;
  itens: { produtoUnidadeId: string; quantidade: number; precoCentavos?: number }[];
  itensDigitados?: { nome: string; unidadeId: string; quantidade: number; observacao: string }[];
};
export type Situacao = 'aberta' | 'confirmada' | 'em_rota' | 'entregue' | 'cancelado';
export type PedidoDaLista = {
  id: string;
  criadoEm: string;
  dataEntrega: string;
  endereco: string;
  notaNumero: number;
  situacao: Situacao;
  // Feito pela equipe para o cliente. Não diz por quem.
  pelaEquipe: boolean;
  quantosItens: number;
  totalCentavos: number;
  itensSemPreco: number;
};
// `aguardando`: escrito à mão, e o admin ainda não resolveu. Do `recusado`, `quantidade` é a pedida.
export type SituacaoDoItem = 'ok' | 'aguardando' | 'recusado';
// Da mais antiga para a mais nova. `por` só vem para o admin.
export type Mudanca = {
  qtdAntes: number;
  qtdDepois: number;
  precoAntesCentavos: number | null;
  precoDepoisCentavos: number | null;
  motivo: string;
  em: string;
  por?: string;
};
export type ItemDoPedido = {
  id: string;
  produtoUnidadeId: string | null;
  nome: string;
  unidade: string;
  conteudo: string | null;
  aceitaFracao: boolean;
  quantidadePedida: number;
  // A que vale. Zero é removido (RN07).
  quantidade: number;
  precoCentavos: number | null;
  subtotalCentavos: number | null;
  situacao: SituacaoDoItem;
  // O que o cliente escreveu, mesmo depois de ligado a um produto. Vazio no item do catálogo.
  nomeDigitado: string | null;
  observacao: string | null;
  motivoDaRecusa: string | null;
  // Já mudou alguma vez depois de pedido, pelo admin ou, depois dele, pelo cliente.
  editado: boolean;
  mudancas: Mudanca[];
};
export type FotoTirada = { id: string; tiradaEm: string };
// Vazios enquanto a nota não foi entregue.
export type Entregue = { entregueEm: string | null; fotos: FotoTirada[] };
export type NotaEntregue = { notaId: string; numero: number; cliente: string; entregueEm: string };
export type Pedido = PedidoDaLista & {
  observacao: string | null;
  versao: number;
  itens: ItemDoPedido[];
  // Da mesma nota, sem os cancelados.
  outrosPedidos: { id: string; criadoEm: string }[];
  // RN04, calculado no servidor. `alterarAte` é o instante em que o horário acaba.
  podeAlterar: boolean;
  alterarAte: string;
  // O admin mudou a data da entrega ao emitir a nota, depois deste pedido (RN04).
  dataMudou: { de: string; para: string } | null;
  // Só quando o admin cancelou o pedido, ou a nota com ele dentro.
  motivoCancelamento: string | null;
  // Só com a nota entregue, e nunca no pedido cancelado.
  notaId: string | null;
} & Entregue;
// `versao` é a que estava na tela. Item que não vem é tirado do pedido.
export type AlteracaoDoPedido = { versao: number; observacao: string; itens: { id: string; quantidade: number }[] };
export type StatusDaNota = 'aberta' | 'confirmada' | 'em_rota' | 'entregue' | 'cancelada';
export type NotaDaLista = {
  id: string;
  numero: number;
  cliente: string;
  endereco: string;
  dataEntrega: string;
  status: StatusDaNota;
  totalCentavos: number;
  // Itens aguardando ou sem preço.
  pendencias: number;
  saldoCentavos: number;
  situacaoPagamento: SituacaoDoPagamento | null;
};
// Só vale depois de entregue (RN29).
export type SituacaoDoPagamento = 'a_confirmar' | 'pendente' | 'parcial' | 'pago';
export type Metodo = 'pix' | 'dinheiro' | 'cartao';
// O produto de um item da pedra ou de uma perda. `produtoUnidadeId` é nulo no escrito à mão, e `unidadeId`, no do catálogo.
export type ProdutoGravado = { produtoUnidadeId: string | null; unidadeId: string | null; aceitaFracao: boolean };
// Venda na pedra (RN42 a RN48). O `id` é criado no aparelho, e `pessoaId` só é comparado com a sessão. Forma ausente é zero. Sem `itens`, é só o total.
export type NovaVendaNaPedra = { id: string; pessoaId: string; haSegundos: number } & CorpoDaVenda;
// A parte que não muda entre as tentativas.
export type CorpoDaVenda = {
  pixCentavos?: number; dinheiroCentavos?: number; cartaoCentavos?: number;
  itens?: ({ quantidade: number; precoCentavos: number } & ({ produtoUnidadeId: string } | { nome: string; unidadeId: string }))[];
};
export type TotaisDaPedra = { totalCentavos: number; pixCentavos: number; dinheiroCentavos: number; cartaoCentavos: number };
// `vendidoPor` e `por` só vêm para o admin.
export type VendaNaPedra = TotaisDaPedra & {
  id: string; data: string; vendidaEm: string;
  itens: (ProdutoGravado & { nome: string; unidade: string; conteudo: string | null; quantidade: number; precoCentavos: number; totalCentavos: number })[];
  minha: boolean;
  vendidoPor?: string;
  anulacao: { motivo: string; em: string; por?: string } | null;
};
// Corrigir (RN68): a nova entra com o dia, a hora e o autor da errada, que o servidor copia. `id` é o da nova, criado no aparelho.
export type CorrecaoDaVenda = { id: string; pessoaId: string } & CorpoDaVenda;
// `totais` sem as anuladas. `vendas` da mais nova para a mais antiga.
export type VendasDoDia = { hoje: string; data: string; totais: TotaisDaPedra; vendas: VendaNaPedra[] };
export type NotaEmAberto = { id: string; numero: number; saldoCentavos: number };
// `notas` da entrega mais antiga para a mais nova. `creditoCentavos` só existe para o admin.
export type AReceber = { id: string; nome: string; saldoCentavos: number; notas: NotaEmAberto[]; creditoCentavos?: number };
type NotaVista = { id: string; saldoVistoCentavos: number };
export type NovoPagamento = { id: string; clienteId: string; valorCentavos: number; metodo: Metodo; notas: NotaVista[] };
export type NotaPaga = { numero: number; valorCentavos: number };
// O que aquele envio fez.
export type PagamentoFeito = { id: string; cliente: string; valorCentavos: number; metodo: Metodo; recebidoEm: string; notas: NotaPaga[]; sobraCentavos: number };
export type UsoDoCredito = { id: string; clienteId: string; creditoVistoCentavos: number; notas: NotaVista[] };
// `recebidoPor` só vem para o admin.
export type Recebido = { id: string; cliente: string; valorCentavos: number; metodo: Metodo; recebidoEm: string; estornadoEm: string | null; recebidoPor?: string };
export type Recebidos = { hoje: string; data: string; pagamentos: Recebido[] };
export type PagamentoAberto = Recebido & {
  clienteId: string;
  sobraCentavos: number;
  aplicacoes: { id: string; notaId: string; numero: number; valorCentavos: number; doCredito: boolean; por: string; em: string; desfeitaEm: string | null }[];
  estorno: { por: string; em: string; motivo: string } | null;
};
export type PagamentoDaNota = {
  pagamentoId: string; valorCentavos: number; valorDoPagamentoCentavos: number; metodo: Metodo; recebidoEm: string; recebidoPor: string; doCredito: boolean; em: string; desfeitaEm: string | null;
};
export type Inicio = { proximasEntregas: ProximaEntrega[]; emAbertoCentavos: number; creditoCentavos: number };
// Vazio não filtra. Com `numero`, os outros não valem.
export type FiltrosDasNotas = { status: StatusDaNota | 'andamento' | 'atrasadas' | 'todas'; data: string; clienteId: string; numero: string; pagamento: '' | 'aberto' | 'pendente' | 'parcial' | 'pago' };
export type NotasAchadas = { notas: NotaDaLista[]; temMais: boolean };
// A nota para o próprio cliente, só depois de entregue. Nunca traz o nome de ninguém da equipe.
export type SituacaoDaMinhaNota = Exclude<SituacaoDoPagamento, 'a_confirmar'>;
export type MinhaNota = {
  id: string; numero: number; dataEntrega: string; endereco: string; totalCentavos: number; pagoCentavos: number; saldoCentavos: number; situacaoPagamento: SituacaoDaMinhaNota;
};
export type MinhasNotas = { notas: MinhaNota[]; temMais: boolean };
// `motivoCancelamento` é vazio se foi o cliente que cancelou.
export type PedidoDaMinhaNota = {
  id: string; criadoEm: string; pelaEquipe: boolean; status: 'enviado' | 'cancelado'; motivoCancelamento: string | null; observacao: string | null; itens: ItemDoPedido[];
};
// `valorCentavos` é só o que entrou nesta nota.
export type PagamentoDaMinhaNota = { valorCentavos: number; metodo: Metodo; recebidoEm: string; doCredito: boolean; estorno: { em: string; motivo: string } | null };
export type MinhaNotaAberta = MinhaNota & { entregueEm: string; fotos: FotoTirada[]; pedidos: PedidoDaMinhaNota[]; pagamentos: PagamentoDaMinhaNota[] };
export type PassoDaNota = {
  antes: StatusDaNota | null;
  depois: StatusDaNota;
  // Cancelamento de um pedido, e não da nota.
  pedidoId: string | null;
  motivo: string | null;
  automatico: boolean;
  por: string;
  em: string;
  // Só quando a emissão mudou a data da entrega.
  dataAntes: string | null;
  dataDepois: string | null;
};
export type PedidoDoDia = { id: string; criadoEm: string; status: 'enviado' | 'cancelado'; observacao: string | null; itens: ItemDoPedido[] };
// A nota para o funcionário: sem quem pediu ou mudou, e sem histórico. `semItens`: nada para entregar.
export type NotaDoDia = NotaDaLista & Entregue & { motivoCancelamento: string | null; semItens: boolean; pagoCentavos: number; pedidos: PedidoDoDia[] };
// Hoje, do funcionário. As datas são do servidor. `atrasadas` só vem com o painel de hoje.
export type Painel = { hoje: string; amanha: string; data: string; notas: NotaDaLista[]; atrasadas: NotaDaLista[] };
// As datas são do servidor. As listas vêm da entrega mais antiga para a mais nova; `entreguesHoje`, pela hora em que foi entregue.
// `notas`: as em rota e as emitidas até amanhã, inteiras, para abrir sem internet. No máximo 100.
export type Entregas = { hoje: string; amanha: string; emRota: NotaDaLista[]; paraSair: NotaDaLista[]; entreguesHoje: NotaDaLista[]; notas: NotaDaEntrega[] };
// `referencia` é a do endereço. `marca` muda com qualquer item, preço ou data.
export type NotaDaEntrega = NotaDoDia & { referencia: string | null; marca: string };
// `quantidade` é a de agora: zero no removido e no não atendido. `soDestaVez`: escrito à mão e aceito fora do catálogo.
export type ItemPendente = {
  id: string;
  nome: string;
  unidade: string;
  conteudo: string | null;
  nomeDigitado: string | null;
  observacao: string | null;
  quantidadePedida: number;
  quantidade: number;
  situacao: 'ok' | 'aguardando' | 'recusado';
  soDestaVez: boolean;
};
export type PedidoPendente = { id: string; criadoEm: string; pelaEquipe: boolean; observacao: string | null; itens: ItemPendente[] };
// `semPreco`: quantos itens impedem emitir por falta de preço.
export type EntregaPendente = { notaId: string; numero: number; dataEntrega: string; endereco: string; semPreco: number; pedidos: PedidoPendente[] };
export type ClienteComPedidos = { id: string; nome: string; entregas: EntregaPendente[] };
// Pedidos, do admin: o que está em nota aberta. `avisos` são sempre de todas as datas.
export type PedidosPendentes = { hoje: string; amanha: string; avisos: { aguardando: number; semPreco: number; atrasados: number }; clientes: ClienteComPedidos[] };
// O que está em Pedidos, somado. Em `escrito`, os aceitos "só desta vez" com o mesmo nome e unidade. `aguardando` é quantos itens ficaram fora da soma.
// `aChegar` é a soma do que falta das encomendas, de todos os fornecedores e datas.
export type LinhaPorProduto = { tipo: 'produto' | 'escrito'; id: string; nome: string; unidade: string; conteudo: string | null; total: number; clientes: number; aChegar: number; unidadeId: string };
export type PedidosPorProduto = { hoje: string; amanha: string; aguardando: number; linhas: LinhaPorProduto[] };
// `lancadoPor` só vem para o admin. Sem `fornecedor`, só a marcação de antes da 1.10. Anulado, não conta na soma.
export type LancamentoDaColeta = {
  id: string;
  fornecedor: string | null;
  // O nome da época, que pode não ser o da linha. Falta na lista guardada no aparelho por uma versão anterior.
  nome?: string;
  unidade?: string;
  conteudo?: string | null;
  // Só vem na lista do dia, e também falta na guardada.
  fornecedorId?: string | null;
  quantidade: number;
  lancadoEm: string;
  meu: boolean;
  lancadoPor?: string;
  motivoAnulacao: string | null;
};
// O que foi pego de um produto em uma unidade. Em `escrito`, os de mesmo nome e unidade que não são do catálogo.
export type LinhaDaColeta = {
  tipo: 'produto' | 'escrito';
  // Em `produto`, é o `produtoUnidadeId`.
  id: string;
  nome: string;
  unidade: string;
  conteudo: string | null;
  // `null` só na marcação antiga de item avulso: não dá para lançar mais dela.
  unidadeId: string | null;
  aceitaFracao: boolean;
  coletado: number;
  lancamentos: LancamentoDaColeta[];
};
// O que o dono encomendou e ainda não chegou. Só no dia de hoje, e sem preço.
export type ABuscar = { fornecedor: string; nome: string; unidade: string; conteudo: string | null; falta: number };
// As datas são do servidor.
export type Coleta = { hoje: string; ontem: string; data: string; linhas: LinhaDaColeta[]; aBuscar: ABuscar[] };
export type ProdutoDaColeta = { id: string; nome: string; unidades: Omit<UnidadeDoCatalogo, 'precoCentavos'>[] };
export type OpcoesDaColeta = { produtos: ProdutoDaColeta[]; unidades: UnidadeParaPedir[]; fornecedores: { id: string; nome: string }[] };
// O produto do catálogo ou o escrito à mão. `id` é criado no aparelho, para o reenvio não duplicar. `pessoaId` só é comparado com a sessão.
export type NovoLancamento = { id: string; pessoaId: string; haSegundos: number } & CorpoDoLancamento;
// A parte que não muda entre as tentativas. É o que fica na fila do aparelho.
// `precoCentavos` só vai do admin: nenhuma resposta da Coleta o traz de volta.
export type CorpoDoLancamento = { fornecedorId: string; quantidade: number; precoCentavos?: number } & ({ produtoUnidadeId: string } | { nome: string; unidadeId: string });
// Corrigir (RN68). Sem preço: o servidor mantém o que havia, se couber.
export type CorrecaoDoLancamento = { id: string; pessoaId: string; fornecedorId: string; quantidade: number } & ({ produtoUnidadeId: string } | { nome: string; unidadeId: string });
export type LancamentoGravado = LancamentoDaColeta & Pick<LinhaDaColeta, 'nome' | 'unidade' | 'conteudo'>;
// O preço de compra, só do admin. `semPreco` de fora é de todos os dias. `totalCentavos` do fornecedor soma só o que veio aqui e tem preço.
export type Compras = { hoje: string; data: string | null; semPreco: number; temMais: boolean; fornecedores: ComprasDoFornecedor[] };
export type ComprasDoFornecedor = { id: string; nome: string; totalCentavos: number; semPreco: number; lancamentos: LancamentoComPreco[] };
export type LancamentoComPreco = {
  id: string;
  nome: string;
  unidade: string;
  conteudo: string | null;
  quantidade: number;
  lancadoEm: string;
  lancadoPor: string;
  precoCentavos: number | null;
  daEncomenda: boolean;
  anteriorCentavos: number | null;
  totalCentavos: number | null;
};
export type PrecoDaCompra = { lancamentoId: string; precoCentavos: number; vistoCentavos?: number };
// A encomenda ao fornecedor, só do admin. O `id` é criado no aparelho, e a situação e o que falta são calculados.
export type NovaEncomenda = { id: string; fornecedorId: string; quantidade: number; precoCentavos?: number } & ({ produtoUnidadeId: string } | { nome: string; unidadeId: string });
export type SituacaoDasEncomendas = 'abertas' | 'encerradas';
export type Encomenda = {
  id: string;
  fornecedor: string;
  fornecedorAtivo: boolean;
  nome: string;
  unidade: string;
  conteudo: string | null;
  quantidade: number;
  chegou: number;
  aChegar: number;
  situacao: 'a_chegar' | 'completa' | 'cancelada';
  precoCentavos: number | null;
  encomendadoEm: string;
};
export type Encomendas = { hoje: string; encomendas: Encomenda[] };
// Em `chegadas`, a quantidade é a parte de cada lançamento que entrou nesta encomenda.
export type EncomendaCompleta = Encomenda & {
  encomendadoPor: string;
  cancelamento: { por: string; em: string; motivo: string } | null;
  chegadas: { lancamentoId: string; quantidade: number; lancadoEm: string; lancadoPor: string; motivoAnulacao: string | null }[];
  precosAnteriores: { precoCentavos: number; por: string; em: string }[];
};
// `versao` volta para a API ao mudar o pedido.
export type PedidoDaNota = PedidoDoDia & { criadoPor: string; versao: number };
// `marca` muda com qualquer item, preço ou data: volta para a API ao emitir e ao cancelar.
export type NotaDoAdmin = Omit<NotaDoDia, 'pedidos'> & { marca: string; pedidos: PedidoDaNota[]; historico: PassoDaNota[]; pagamentos: PagamentoDaNota[] };
// Outra nota do mesmo cliente e endereço no dia escolhido ao emitir.
export type OutraNota = Pick<NotaDaLista, 'id' | 'numero' | 'status' | 'totalCentavos'>;
// `outrasVistas` são os ids das que o admin viu ao confirmar que quer mais de uma no dia (RN66).
export type Emissao = { marca: string; dataEntrega: string; outrasVistas: string[] };
// Os vistos são os que estavam na tela: a API só compara. Sem `precoCentavos`, o preço fica como está.
export type EdicaoDoItem = { quantidade: number; quantidadeVista: number; precoCentavos?: number; precoVistoCentavos?: number; motivo: string };
// O que o admin precisa para resolver. `versao` é a do pedido.
export type ItemAguardando = {
  id: string;
  versao: number;
  nome: string;
  unidadeId: string;
  unidade: string;
  quantidade: number;
  observacao: string | null;
  cliente: string;
  endereco: string;
  dataEntrega: string;
  notaNumero: number;
  pedidoEm: string;
  observacaoDoPedido: string | null;
};
export type ItemResolvido = Pick<ItemDoPedido, 'id' | 'nome' | 'unidade' | 'situacao'>;
// As quatro formas da RN22, cada uma com os seus campos.
export type Resolucao =
  | { forma: 'ligar'; produtoId: string }
  | { forma: 'cadastrar'; nome: string }
  | { forma: 'aceitar' }
  | { forma: 'recusar'; motivo: string };
// Um produto em uma unidade, com o preço geral de agora. `ativo` vale para o produto, a unidade e a ligação entre os dois.
export type PrecoDoDia = {
  produtoUnidadeId: string;
  nome: string;
  categoria: string | null;
  unidade: string;
  conteudo: string | null;
  disponivel: boolean;
  ativo: boolean;
  precoCentavos: number | null;
  desde: string | null;
  // Os que recebem o preço ao salvar.
  itensSemPreco: number;
};
// Aceito "só desta vez" e ainda sem preço.
export type ItemAvulso = {
  id: string;
  nome: string;
  unidade: string;
  quantidade: number;
  observacao: string | null;
  cliente: string;
  dataEntrega: string;
  notaNumero: number;
};
export type PrecosDoDia = { precos: PrecoDoDia[]; avulsos: ItemAvulso[] };
// `vistoCentavos` é o preço que estava na tela. Sem ele, não havia: a API só compara.
export type PrecoNovo = { produtoUnidadeId: string; valorCentavos: number; vistoCentavos?: number };
export type PrecosLancados = { precosSalvos: number; itensPreenchidos: number };
// `pedidos` é quantos vão juntos.
export type ProximaEntrega = { data: string; endereco: string; situacao: Situacao; pedidos: number; totalCentavos: number; itensSemPreco: number };
export type ClienteDaLista = { id: string; nome: string; telefone: string; ativo: boolean; enderecosAtivos: number };
export type Endereco = { id: string; descricao: string; referencia: string | null; ativo: boolean; versao: number };
export type Cliente = {
  id: string;
  nome: string;
  telefone: string;
  documento: string | null;
  ativo: boolean;
  versao: number;
  enderecos: Endereco[];
};
export type DadosDoCliente = { nome: string; telefone: string; documento: string };
// Na lista vem sem o documento, que só aparece no cadastro.
type FornecedorSemConta = { id: string; nome: string; telefone: string | null; ativo: boolean };
// `faltaPagarCentavos` negativo é adiantado (RN62). `semPreco` são os lançamentos da coleta que ainda não entram na conta.
export type FornecedorDaLista = FornecedorSemConta & { faltaPagarCentavos: number; semPreco: number };
export type Fornecedor = FornecedorSemConta & { documento: string | null; versao: number };
// O horário limite do cliente. `limiteHora` é "18:00". `exemplos` tem uma entrega para cada escolha possível de dias, com o último dia para pedir.
export type Configuracao = { limiteDiasAntes: number; limiteHora: string; versao: number; exemplos: { diasAntes: number; entrega: string; pedirAte: string }[] };
export type DadosDoFornecedor = { nome: string; telefone: string; documento: string };
// O cheque só existe aqui: o cliente paga com Pix, dinheiro e cartão (RN25).
export type MetodoAoFornecedor = 'pix' | 'dinheiro' | 'cartao' | 'cheque';
export type NovoPagamentoAoFornecedor = { id: string; valorCentavos: number; metodo: MetodoAoFornecedor; pagoEm: string };
type Desfeito = { por: string; em: string; motivo: string };
export type PagamentoAoFornecedor = NovoPagamentoAoFornecedor & { lancadoPor: string; lancadoEm: string; estorno: Desfeito | null };
export type LancamentoDaConta = Omit<LancamentoComPreco, 'daEncomenda' | 'anteriorCentavos'> & { anulacao: Desfeito | null };
// Os totais são de todo o histórico. `lancamentos` e `pagamentos`, só do `mes`. `meses` são os que têm algo, e sempre o de hoje, do mais novo para o mais antigo.
export type ContaDoFornecedor = {
  hoje: string;
  fornecedor: FornecedorSemConta;
  compradoCentavos: number;
  pagoCentavos: number;
  faltaPagarCentavos: number;
  semPreco: number;
  mes: string;
  meses: string[];
  lancamentos: LancamentoDaConta[];
  pagamentos: PagamentoAoFornecedor[];
};
// O que o fornecedor vê do próprio cadastro (RN65). Os totais são de todo o histórico. `entregas` e `recebimentos`, só do `mes`.
// `aReceberCentavos` negativo é adiantado. Entrega sem preço fica fora do total, e a anulada vem sem ele.
export type EntregaDoFornecedor = {
  id: string; dia: string; nome: string; unidade: string; conteudo: string | null; quantidade: number; precoCentavos: number | null; totalCentavos: number | null; anulada: boolean;
};
export type Recebimento = { id: string; pagoEm: string; valorCentavos: number; metodo: MetodoAoFornecedor; estornado: boolean };
export type MinhasEntregas = {
  hoje: string;
  fornecedor: string;
  entregueCentavos: number;
  recebidoCentavos: number;
  aReceberCentavos: number;
  semPreco: number;
  mes: string;
  meses: string[];
  entregas: EntregaDoFornecedor[];
  recebimentos: Recebimento[];
};
// Despesa, outra receita e retirada (RN34), só do admin. `pagoEm` nulo é despesa a pagar (RN39). Nas outras, é igual a `data`.
export type TipoDeLancamento = 'despesa' | 'receita_avulsa' | 'retirada';
export type Lancamento = {
  id: string;
  tipo: TipoDeLancamento;
  categoria: string;
  descricao: string | null;
  valorCentavos: number;
  data: string;
  pagoEm: string | null;
  metodo: Metodo | null;
  socio: string | null;
  temComprovante: boolean;
  criadoPor: string;
  criadoEm: string;
  // Quem marcou como paga depois. Nulo se já foi lançada paga.
  pagoPor: string | null;
  anulacao: Desfeito | null;
};
export type LancamentoAberto = { hoje: string; lancamento: Lancamento };
// `meses` são os que têm algo, e sempre o de hoje, do mais novo para o mais antigo.
export type LancamentosDoMes = { hoje: string; mes: string; meses: string[]; lancamentos: Lancamento[] };
export type OpcoesDoFinanceiro = { hoje: string; categorias: { id: string; nome: string; tipo: TipoDeLancamento }[]; socios: { id: string; nome: string }[] };
// Os números de um período, com os dois dias incluídos (RN36 e RN37). Quem soma é o banco. Resultado e movimento podem ser negativos.
export type NumerosDoPeriodo = {
  inicio: string; fim: string;
  notasCentavos: number; pedraCentavos: number; receitasCentavos: number; comprasCentavos: number; despesasCentavos: number; resultadoCentavos: number;
  entrouCentavos: number; saiuCentavos: number; movimentoCentavos: number;
};
// `aReceberCentavos` e `aPagarCentavos` são de hoje, de todos os meses: não mudam com o período.
export type ResumoFinanceiro = {
  hoje: string;
  atual: NumerosDoPeriodo;
  anterior: NumerosDoPeriodo;
  semDespesa: boolean;
  comprasSemPreco: number;
  retiradas: { id: string; nome: string; valorCentavos: number }[];
  aReceberCentavos: number;
  aPagarCentavos: number;
};
// Primeiro o cliente que deve há mais tempo, e as notas também. O crédito não é descontado (RN28).
export type ClienteQueDeve = {
  id: string;
  nome: string;
  ativo: boolean;
  saldoCentavos: number;
  creditoCentavos: number;
  notas: { id: string; numero: number; dataEntrega: string; saldoCentavos: number }[];
};
export type FinanceiroAReceber = { totalCentavos: number; creditoCentavos: number; clientes: ClienteQueDeve[] };
export type FinanceiroAPagar = { hoje: string; totalCentavos: number; despesas: Lancamento[]; fornecedores: { id: string; nome: string; faltaPagarCentavos: number; semPreco: number }[] };
// O dinheiro que entrou de venda (etapa 4.3), só do admin. `fica` é o recebido menos o estornado, e pode ser negativo.
export type Formas = { pixCentavos: number; dinheiroCentavos: number; cartaoCentavos: number; totalCentavos: number };
export type ContaDeRecebido = { recebeu: Formas; estornado: Formas; fica: Formas };
export type PessoaQueRecebeu = { id: string; nome: string; notas: Formas; pedra: Formas } & ContaDeRecebido;
export type RecebidoPorPessoa = { hoje: string; inicio: string; fim: string; pessoas: PessoaQueRecebeu[]; total: ContaDeRecebido };
export type OrigemDaVenda = 'todas' | 'notas' | 'pedra';
export type ProdutoVendido = { chave: string; nome: string; unidade: string; conteudo: string | null; quantidade: number; valorCentavos: number };
// `soComTotalCentavos`: as vendas na pedra sem itens, que ficam fora da lista (RN48).
export type MaisVendidos = { hoje: string; inicio: string; fim: string; origem: OrigemDaVenda; totalCentavos: number; soComTotalCentavos: number; produtos: ProdutoVendido[] };
// O `id` é criado no aparelho. O que falta não vai: a API recusa nulo. `pagoEm` é só de despesa; `socioId`, só de retirada.
export type LancamentoParaGravar = { id: string; tipo: TipoDeLancamento; categoriaId: string; valorCentavos: number; data: string; descricao?: string; pagoEm?: string; metodo?: Metodo; socioId?: string };
// Os CSV do mês para o contador, só do admin. `mesAberto`: é o mês de hoje, que ainda pode mudar. `linhas` não conta o cabeçalho.
export type ArquivoDoMes = { nome: string; titulo: string; linhas: number; conteudo: string };
export type Exportacao = { mes: string; mesAberto: boolean; arquivos: ArquivoDoMes[] };
// O que estragou, caiu ou sumiu (RN63), só do admin. O `id` é criado no aparelho.
export type NovaPerda = { id: string; quantidade: number; motivo?: string } & ({ produtoUnidadeId: string } | { nome: string; unidadeId: string });
export type Perda = ProdutoGravado & {
  id: string;
  nome: string;
  unidade: string;
  conteudo: string | null;
  quantidade: number;
  motivo: string | null;
  lancadoEm: string;
  lancadoPor: string;
  anulacao: Desfeito | null;
};
export type Perdas = { hoje: string; perdas: Perda[]; temMais: boolean };
// Sem nenhuma contagem ainda, `ligado` é falso e `linhas` vem vazia. `contadoEm` nulo: falta contar. `galpao` pode ser negativo.
export type LinhaDoEstoque = {
  tipo: 'produto' | 'escrito';
  id: string;
  nome: string;
  unidade: string;
  unidadeId: string;
  conteudo: string | null;
  galpao: number;
  aChegar: number;
  comAChegar: number;
  pedidos: number;
  faltam: number;
  contadoEm: string | null;
};
export type Estoque = { ligado: boolean; aguardando: number; linhas: LinhaDoEstoque[] };
export type NovaContagem = { id: string; quantidade: number } & ({ produtoUnidadeId: string } | { nome: string; unidadeId: string });
export type Contagem = { id: string; nome: string; unidade: string; conteudo: string | null; quantidade: number; contadoEm: string };
// `aChegar` é só informação: não diminui `falta`. `jaEmitido` é de outras notas que ainda vão sair.
export type FaltaDoProduto = { chave: string; nome: string; unidade: string; conteudo: string | null; nestaNota: number; galpao: number; jaEmitido: number; falta: number; aChegar: number; contado: boolean };
export type FaltaNaNota = { ligado: boolean; faltas: FaltaDoProduto[] };
export type DadosDoEndereco = { descricao: string; referencia: string };
export type Pessoa = {
  id: string;
  nome: string;
  telefone: string;
  papel: Papel;
  clienteId: string | null;
  fornecedorId: string | null;
  ativo: boolean;
  versao: number;
  temSenha: boolean;
  // Até quando vale o link aberto. O link em si só vem em LinkGerado.
  linkAte: string | null;
};
// `papel` vazio é o campo ainda sem escolha: quem recusa é a API.
export type DadosDaPessoa = { nome: string; telefone: string; papel?: Papel | '' };
// `caminho` dá acesso à conta. Fica só no estado da tela que mostra: nunca no React Query, no aparelho, no endereço ou em aviso.
export type LinkGerado = { nome: string; telefone: string; papel: Papel; expiraEm: string; caminho: string };
export type ConviteAberto = { nome: string; telefone: string; trocaDeSenha: boolean };

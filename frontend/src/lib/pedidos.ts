import { queryOptions, useQuery } from '@tanstack/react-query';
import { ESTOQUE, FINANCEIRO, LISTA, MUDA_COM_PRECO } from '@/lib/catalogo';
import { reais } from '@/lib/dinheiro';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
import { buscarPedido, listarItensAguardando, listarPedidos, verOpcoesDeEntrega, verInicio, verUnidadesParaPedir } from '@/services/api';
import type { ItemDoPedido, Mudanca, PedidoDaLista, Situacao } from '@/types/api';

const PEDIDOS = ['pedidos'];
const PROXIMAS_ENTREGAS = ['proximas-entregas'];
// De tempo em tempo com a tela aberta: o horário de pedir pode acabar enquanto a pessoa monta.
export const CONFERIR_MS = 60_000;

export const usePedidos = () => useQuery({ queryKey: PEDIDOS, queryFn: ({ signal }) => listarPedidos(signal), ...LISTA });
export const consultaDoPedido = (id: string) => queryOptions({ queryKey: [...PEDIDOS, id], queryFn: ({ signal }) => buscarPedido(id, signal), ...LISTA });
export const usePedido = (id: string) => useQuery(consultaDoPedido(id));
const OPCOES_DE_ENTREGA = ['opcoes-de-entrega'];
export const consultaDasOpcoes = { queryKey: OPCOES_DE_ENTREGA, queryFn: ({ signal }: { signal: AbortSignal }) => verOpcoesDeEntrega(signal), ...LISTA };
export const useInicio = () => useQuery({ queryKey: PROXIMAS_ENTREGAS, queryFn: ({ signal }) => verInicio(signal), ...LISTA });

const UNIDADES_PARA_PEDIR = ['unidades-para-pedir'];
// Sem elas não dá para escrever o item: tenta de novo até chegarem.
export const useUnidadesParaPedir = () =>
  useQuery({
    queryKey: UNIDADES_PARA_PEDIR, queryFn: ({ signal }) => verUnidadesParaPedir(signal), ...LISTA,
    refetchInterval: ({ state }) => (state.data ? false : CONFERIR_MS),
  });
export const MUDA_COM_UNIDADE_PARA_PEDIR = [UNIDADES_PARA_PEDIR];

const ITENS_AGUARDANDO = ['itens-aguardando'];
export const useItensAguardando = () => useQuery({ queryKey: ITENS_AGUARDANDO, queryFn: ({ signal }) => listarItensAguardando(signal), ...LISTA });
// Resolvido, o item pode ficar esperando preço. Com o preço posto, o pedido ganha versão nova, e a lista de aguardando a traz.
// O Financeiro: corrigir a nota já entregue muda o que foi vendido.
export const MUDA_COM_ITEM_RESOLVIDO = [ITENS_AGUARDANDO, ...MUDA_COM_PRECO, ESTOQUE, FINANCEIRO];

export const MUDA_COM_PEDIDO = [PEDIDOS, PROXIMAS_ENTREGAS];

export const NOME_DA_SITUACAO: Record<Situacao, string> = {
  aberta: 'Enviado', confirmada: 'Confirmado', em_rota: 'Saiu para entrega', entregue: 'Entregue', cancelado: 'Cancelado',
};

// O item recusado e o removido não mudam nem saem do pedido.
export const mudaveis = (itens: ItemDoPedido[]) => itens.filter((item) => item.situacao !== 'recusado' && item.quantidade > 0);
export const temOQueAlterar = (itens: ItemDoPedido[]) => mudaveis(itens).length > 0;

export const foiRemovido = ({ situacao, quantidade }: ItemDoPedido) => situacao !== 'recusado' && quantidade === 0;

// "Motivo: Faltou na lavoura."
export const textoDoMotivo = (motivo: string): string => `Motivo: ${motivo}${/[.!?…]$/.test(motivo) ? '' : '.'}`;

// RN09: "De 10 para 5. Preço de R$ 75,00 para R$ 70,00. Motivo: Faltou na lavoura."
export function textoDaMudanca({ qtdAntes, qtdDepois, precoAntesCentavos, precoDepoisCentavos, motivo }: Mudanca): string {
  const partes: string[] = [];
  if (qtdAntes !== qtdDepois) partes.push(`De ${mostrarQuantidade(qtdAntes)} para ${mostrarQuantidade(qtdDepois)}.`);
  if (precoDepoisCentavos !== null && precoAntesCentavos !== precoDepoisCentavos) {
    partes.push(precoAntesCentavos === null ? `Preço de ${reais(precoDepoisCentavos)}.` : `Preço de ${reais(precoAntesCentavos)} para ${reais(precoDepoisCentavos)}.`);
  }
  return [...partes, textoDoMotivo(motivo)].join(' ');
}

export const numeroDaNota = (numero: number): string => `Nota ${String(numero).padStart(4, '0')}`;
export const quantosItens = (n: number): string => (n === 1 ? '1 item' : `${n} itens`);

// Para mostrar antes de gravar. O que vale é o total que a API devolve.
export function somar(itens: { quantidade: number; precoCentavos: number | null }[]) {
  const comPreco = itens.flatMap(({ quantidade, precoCentavos }) => (precoCentavos === null ? [] : subtotal(quantidade, precoCentavos)));
  return { totalCentavos: comPreco.reduce((a, b) => a + b, 0), quantosItens: itens.length, itensSemPreco: itens.length - comPreco.length };
}

// Item sem preço nunca entra como zero sem aviso.
export function textosDoTotal({ totalCentavos, quantosItens: itens, itensSemPreco }: Pick<PedidoDaLista, 'totalCentavos' | 'quantosItens' | 'itensSemPreco'>): string[] {
  if (itensSemPreco === 0) return [`Total ${reais(totalCentavos)}`];
  if (itensSemPreco === itens) return ['Preço a confirmar'];
  return [`Total até agora ${reais(totalCentavos)}`, `${quantosItens(itensSemPreco)} com preço a confirmar`];
}

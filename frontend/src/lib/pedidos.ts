import { queryOptions, useQuery } from '@tanstack/react-query';
import { LISTA, MUDA_COM_PRECO } from '@/lib/catalogo';
import { reais } from '@/lib/dinheiro';
import { subtotal } from '@/lib/quantidade';
import { buscarPedido, listarItensAguardando, listarPedidos, verOpcoesDeEntrega, verProximasEntregas, verUnidadesParaPedir } from '@/services/api';
import type { ItemDoPedido, PedidoDaLista, Situacao } from '@/types/api';

const PEDIDOS = ['pedidos'];
const PROXIMAS_ENTREGAS = ['proximas-entregas'];
// De tempo em tempo com a tela aberta: o horário de pedir pode acabar enquanto a pessoa monta.
const CONFERIR_MS = 60_000;

export const usePedidos = () => useQuery({ queryKey: PEDIDOS, queryFn: ({ signal }) => listarPedidos(signal), ...LISTA });
export const consultaDoPedido = (id: string) => queryOptions({ queryKey: [...PEDIDOS, id], queryFn: ({ signal }) => buscarPedido(id, signal), ...LISTA });
export const usePedido = (id: string) => useQuery(consultaDoPedido(id));
export const consultaDasOpcoes = queryOptions({ queryKey: ['opcoes-de-entrega'], queryFn: ({ signal }) => verOpcoesDeEntrega(signal), ...LISTA });
export const useOpcoesDeEntrega = () => useQuery({ ...consultaDasOpcoes, refetchInterval: CONFERIR_MS });
export const useProximasEntregas = () => useQuery({ queryKey: PROXIMAS_ENTREGAS, queryFn: ({ signal }) => verProximasEntregas(signal), ...LISTA });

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
export const MUDA_COM_ITEM_RESOLVIDO = [ITENS_AGUARDANDO, ...MUDA_COM_PRECO];

export const MUDA_COM_PEDIDO = [PEDIDOS, PROXIMAS_ENTREGAS];

export const NOME_DA_SITUACAO: Record<Situacao, string> = {
  aberta: 'Enviado', confirmada: 'Confirmado', em_rota: 'Saiu para entrega', entregue: 'Entregue', cancelado: 'Cancelado',
};

// O item recusado não muda nem sai do pedido.
export const mudaveis = (itens: ItemDoPedido[]) => itens.filter((item) => item.situacao !== 'recusado');
export const temOQueAlterar = (itens: ItemDoPedido[]) => mudaveis(itens).length > 0;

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

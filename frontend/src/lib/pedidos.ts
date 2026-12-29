import { useQuery } from '@tanstack/react-query';
import { LISTA } from '@/lib/catalogo';
import { reais } from '@/lib/dinheiro';
import { buscarPedido, listarPedidos, verOpcoesDeEntrega } from '@/services/api';
import type { PedidoDaLista, Situacao } from '@/types/api';

const PEDIDOS = ['pedidos'];
// De tempo em tempo com a tela aberta: o horário de pedir pode acabar enquanto a pessoa monta.
const CONFERIR_MS = 60_000;

export const usePedidos = () => useQuery({ queryKey: PEDIDOS, queryFn: ({ signal }) => listarPedidos(signal), ...LISTA });
export const usePedido = (id: string) => useQuery({ queryKey: [...PEDIDOS, id], queryFn: ({ signal }) => buscarPedido(id, signal), ...LISTA });
export const useOpcoesDeEntrega = () =>
  useQuery({ queryKey: ['opcoes-de-entrega'], queryFn: ({ signal }) => verOpcoesDeEntrega(signal), refetchInterval: CONFERIR_MS, ...LISTA });

export const MUDA_COM_PEDIDO = [PEDIDOS];

export const NOME_DA_SITUACAO: Record<Situacao, string> = {
  aberta: 'Enviado', confirmada: 'Confirmado', em_rota: 'Saiu para entrega', entregue: 'Entregue', cancelado: 'Cancelado',
};

export const quantosItens = (n: number): string => (n === 1 ? '1 item' : `${n} itens`);

// Item sem preço nunca entra como zero sem aviso.
export function textosDoTotal({ totalCentavos, quantosItens: itens, itensSemPreco }: Pick<PedidoDaLista, 'totalCentavos' | 'quantosItens' | 'itensSemPreco'>): string[] {
  if (itensSemPreco === 0) return [`Total ${reais(totalCentavos)}`];
  if (itensSemPreco === itens) return ['Preço a confirmar'];
  return [`Total até agora ${reais(totalCentavos)}`, `${quantosItens(itensSemPreco)} com preço a confirmar`];
}

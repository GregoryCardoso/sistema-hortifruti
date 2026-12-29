import { NaoEncontrado } from '@/components/Consulta';
import { PEDIDOS } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';

export const PedidoNaoEncontrado = () => <NaoEncontrado texto="Pedido não encontrado." caminho={PEDIDOS} acao="Ver pedidos" />;
export const pedidoSumiu = (erro: Error | null) => erro instanceof ApiRequestError && erro.code === 'PEDIDO_NAO_ENCONTRADO';

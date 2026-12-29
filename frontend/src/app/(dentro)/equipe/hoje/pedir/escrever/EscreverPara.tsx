'use client';

import TelaDeEscrever from '@/components/pedido/TelaDeEscrever';
import PedidoPara from '../PedidoPara';

export default function EscreverPara() {
  return <PedidoPara campo="cliente">{(para) => <TelaDeEscrever para={para} />}</PedidoPara>;
}

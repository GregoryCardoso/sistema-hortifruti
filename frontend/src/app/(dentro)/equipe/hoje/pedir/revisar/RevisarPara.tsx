'use client';

import TelaDeRevisar from '@/components/pedido/TelaDeRevisar';
import PedidoPara from '../PedidoPara';

export default function RevisarPara() {
  return <PedidoPara campo="cliente">{(para, consulta) => <TelaDeRevisar para={para} consulta={consulta} />}</PedidoPara>;
}

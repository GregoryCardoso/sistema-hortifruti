'use client';

import TelaDoCatalogo from '@/components/pedido/TelaDoCatalogo';
import PedidoPara from '../PedidoPara';

export default function CatalogoDoCliente() {
  return <PedidoPara campo="id">{(para, consulta) => <TelaDoCatalogo para={para} consulta={consulta} />}</PedidoPara>;
}

'use client';

import { comItem, useVendaGuardada } from '@/lib/pedra';
import { PEDRA } from '@/lib/telas';
import EscolherParaAVenda from '../EscolherParaAVenda';

export default function AdicionarProduto() {
  const [, guardar] = useVendaGuardada();
  return <EscolherParaAVenda volta={PEDRA} onAdicionar={(item) => guardar((venda) => comItem(venda, item))} />;
}

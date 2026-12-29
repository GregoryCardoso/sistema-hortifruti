'use client';

import TelaDeEscrever from '@/components/pedido/TelaDeEscrever';
import { useQuemEntrou } from '@/lib/sessao';
import { paraMim } from '../../paraMim';

export default function EscreverItem() {
  const { usuario } = useQuemEntrou();
  return usuario ? <TelaDeEscrever key={usuario.id} para={paraMim(usuario.id)} /> : null;
}

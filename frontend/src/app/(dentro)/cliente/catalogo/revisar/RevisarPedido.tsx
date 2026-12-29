'use client';

import TelaDeRevisar from '@/components/pedido/TelaDeRevisar';
import { useCatalogo } from '@/lib/catalogo';
import { useQuemEntrou } from '@/lib/sessao';
import { paraMim } from '../../paraMim';

const RevisarDe = ({ usuarioId }: { usuarioId: string }) => <TelaDeRevisar para={paraMim(usuarioId)} consulta={useCatalogo(usuarioId)} />;

export default function RevisarPedido() {
  const { usuario } = useQuemEntrou();
  return usuario ? <RevisarDe key={usuario.id} usuarioId={usuario.id} /> : null;
}

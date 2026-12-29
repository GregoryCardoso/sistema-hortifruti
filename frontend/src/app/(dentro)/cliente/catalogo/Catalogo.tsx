'use client';

import TelaDoCatalogo from '@/components/pedido/TelaDoCatalogo';
import { useCatalogo } from '@/lib/catalogo';
import { useQuemEntrou } from '@/lib/sessao';
import { paraMim } from '../paraMim';

const CatalogoDe = ({ usuarioId }: { usuarioId: string }) => <TelaDoCatalogo para={paraMim(usuarioId)} consulta={useCatalogo(usuarioId)} />;

export default function Catalogo() {
  const { usuario } = useQuemEntrou();
  return usuario ? <CatalogoDe key={usuario.id} usuarioId={usuario.id} /> : null;
}

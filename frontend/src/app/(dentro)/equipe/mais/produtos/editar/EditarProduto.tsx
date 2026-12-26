'use client';

import { useSearchParams } from 'next/navigation';
import { NaoEncontrado } from '@/components/Consulta';
import { PRODUTOS } from '@/lib/telas';
import AbrirFormulario from '../AbrirFormulario';

export default function EditarProduto() {
  const id = useSearchParams().get('id');
  if (!id) return <NaoEncontrado texto="Produto não encontrado." caminho={PRODUTOS} acao="Ver produtos" />;
  return <AbrirFormulario key={id} id={id} />;
}

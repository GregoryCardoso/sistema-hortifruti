'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { UNIDADES } from '@/lib/telas';
import { listarUnidades } from '@/services/api';
import FormularioDaUnidade from '../FormularioDaUnidade';

export default function EditarUnidade() {
  const id = useSearchParams().get('id');
  const consulta = useQuery({
    queryKey: ['formulario-da-unidade', id],
    // São poucas: não há rota para uma só.
    queryFn: async ({ signal }) => (await listarUnidades(signal)).find((unidade) => unidade.id === id) ?? null,
    enabled: Boolean(id),
    ...SO_AO_ABRIR,
  });
  const naoEncontrada = <NaoEncontrado texto="Unidade não encontrada." caminho={UNIDADES} acao="Ver unidades" />;
  if (!id) return naoEncontrada;
  return (
    <Consulta consulta={consulta}>
      {(unidade) => (unidade ? <FormularioDaUnidade key={unidade.id} unidade={unidade} /> : naoEncontrada)}
    </Consulta>
  );
}

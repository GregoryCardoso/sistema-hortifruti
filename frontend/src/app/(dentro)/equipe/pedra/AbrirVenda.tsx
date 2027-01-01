'use client';

import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { useVendasDoDia } from '@/lib/pedra';
import { VENDAS_DA_PEDRA } from '@/lib/telas';
import type { VendaNaPedra, VendasDoDia } from '@/types/api';

const SemVenda = ({ texto }: { texto: string }) => <NaoEncontrado texto={texto} caminho={VENDAS_DA_PEDRA} acao="Ver vendas do dia" />;

// `dia` é o da venda.
type Props = { jaAnulada: string; children: (venda: VendaNaPedra, dia: string) => ReactNode };

function Aberta({ id, lista: { data, vendas }, jaAnulada, children }: Props & { id: string; lista: VendasDoDia }) {
  const achada = vendas.find((venda) => venda.id === id);
  // A de quando a tela abriu: depois de gravar, a lista muda antes de a tela trocar.
  const [aberta, setAberta] = useState(achada && { venda: achada, dia: data });
  if (!aberta && achada) setAberta({ venda: achada, dia: data });
  if (!aberta) return <SemVenda texto="Venda não encontrada." />;
  return aberta.venda.anulacao ? <SemVenda texto={jaAnulada} /> : children(aberta.venda, aberta.dia);
}

// A venda do endereço, para anular ou corrigir. `id` é como "Voltar" de Adicionar produto a devolve.
export default function AbrirVenda(props: Props) {
  const busca = useSearchParams();
  const id = busca.get('venda') ?? busca.get('id');
  const consulta = useVendasDoDia(busca.get('data') ?? '');
  if (!id) return <SemVenda texto="Venda não encontrada." />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(lista) => <Aberta key={id} id={id} lista={lista} {...props} />}
    </Consulta>
  );
}

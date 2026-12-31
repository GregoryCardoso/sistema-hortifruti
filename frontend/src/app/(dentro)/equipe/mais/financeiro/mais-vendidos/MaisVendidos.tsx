'use client';

import { useState } from 'react';
import { buscaDoPeriodo, usePeriodoNoEndereco } from '@/lib/financeiro';
import { useMaisVendidos } from '@/lib/recebidoEVendidos';
import type { OrigemDaVenda } from '@/types/api';
import DoPeriodo from '../DoPeriodo';
import Opcoes from '../Opcoes';
import Produtos from './Produtos';

const ORIGENS: Record<OrigemDaVenda, string> = { todas: 'Todas', notas: 'Notas', pedra: 'Pedra' };

export default function MaisVendidos() {
  const [periodo, mudar] = usePeriodoNoEndereco();
  const [origem, setOrigem] = useState<OrigemDaVenda>('todas');
  const busca = buscaDoPeriodo(periodo);
  return (
    <DoPeriodo
      periodo={periodo}
      onMudar={mudar}
      consulta={useMaisVendidos(busca, origem)}
      chave={`${busca}:${origem}`}
      campos={<Opcoes titulo="Vendas" name="origem" opcoes={ORIGENS} escolhida={origem} onEscolher={(qual) => qual && setOrigem(qual)} />}
    >
      {(vendidos) => <Produtos vendidos={vendidos} />}
    </DoPeriodo>
  );
}

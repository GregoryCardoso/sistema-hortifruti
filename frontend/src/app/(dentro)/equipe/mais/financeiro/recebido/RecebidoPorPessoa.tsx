'use client';

import { buscaDoPeriodo, usePeriodoNoEndereco, type Periodo } from '@/lib/financeiro';
import { useRecebidoPorPessoa } from '@/lib/recebidoEVendidos';
import DoPeriodo from '../DoPeriodo';
import Pessoas from './Pessoas';

// Serve para conferir o dia.
const HOJE: Periodo = { tipo: 'hoje' };

export default function RecebidoPorPessoa() {
  const [periodo, mudar] = usePeriodoNoEndereco(HOJE);
  const busca = buscaDoPeriodo(periodo);
  return (
    <DoPeriodo periodo={periodo} onMudar={mudar} consulta={useRecebidoPorPessoa(busca)} chave={busca}>
      {(recebido) => <Pessoas recebido={recebido} />}
    </DoPeriodo>
  );
}

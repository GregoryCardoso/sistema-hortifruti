'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { consultaDaNotaDoDia } from '@/lib/notas';
import { HOJE } from '@/lib/telas';
import { notaSumiu } from '../../notas/NotaNaoEncontrada';
import styles from '../../notas/Notas.module.css';
import { CabecalhoDaNota, Pedido, TotalDaNota } from '../../notas/PartesDaNota';

// Também quando ela saiu do que o funcionário pode ver.
const Sumiu = () => <NaoEncontrado texto="Nota não encontrada." caminho={HOJE} acao="Voltar para Hoje" />;

// Só para ver: nenhuma ação daqui é do funcionário.
function Aberta({ id }: { id: string }) {
  const consulta = useQuery(consultaDaNotaDoDia(id));
  if (notaSumiu(consulta.error)) return <Sumiu />;
  return (
    <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar. A nota pode ter mudado.">
      {(nota) => (
        <div className={styles.tela}>
          <CabecalhoDaNota nota={nota} />
          {nota.pedidos.map((pedido) => (
            <Pedido key={pedido.id} pedido={pedido} vale={pedido.status === 'enviado' && nota.status !== 'cancelada'} />
          ))}
          <TotalDaNota nota={nota} />
        </div>
      )}
    </Consulta>
  );
}

export default function NotaDoFuncionario() {
  const id = useSearchParams().get('id');
  return id ? <Aberta key={id} id={id} /> : <Sumiu />;
}

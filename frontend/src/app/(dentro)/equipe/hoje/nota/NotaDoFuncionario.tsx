'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import FotoDaEntrega from '@/components/FotoDaEntrega';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { consultaDaNotaDoDia } from '@/lib/notas';
import { HOJE, telaDaEntrega } from '@/lib/telas';
import { notaSumiu } from '../../notas/NotaNaoEncontrada';
import styles from '../../notas/Notas.module.css';
import PagamentoDaNota from '../../notas/PagamentoDaNota';
import { CabecalhoDaNota, Pedido, SECUNDARIA, TotalDaNota } from '../../notas/PartesDaNota';

// Também quando ela saiu do que o funcionário pode ver.
const Sumiu = () => <NaoEncontrado texto="Nota não encontrada." caminho={HOJE} acao="Voltar para Hoje" />;

// Só para ver. Sair para a rota e entregar são em Entregas.
function Aberta({ id }: { id: string }) {
  const consulta = useQuery(consultaDaNotaDoDia(id));
  if (notaSumiu(consulta.error)) return <Sumiu />;
  return (
    <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar. A nota pode ter mudado.">
      {(nota) => (
        <div className={styles.tela}>
          <CabecalhoDaNota nota={nota} />
          <FotoDaEntrega entrega={nota} />
          {['confirmada', 'em_rota'].includes(nota.status) && (
            <Link href={telaDaEntrega(nota.id)} prefetch={false} className={SECUNDARIA}>
              Abrir em Entregas
            </Link>
          )}
          {nota.pedidos.map((pedido) => (
            <Pedido key={pedido.id} pedido={pedido} vale={pedido.status === 'enviado' && nota.status !== 'cancelada'} />
          ))}
          <TotalDaNota nota={nota} />
          <PagamentoDaNota nota={nota} />
        </div>
      )}
    </Consulta>
  );
}

export default function NotaDoFuncionario() {
  const id = useSearchParams().get('id');
  return id ? <Aberta key={id} id={id} /> : <Sumiu />;
}

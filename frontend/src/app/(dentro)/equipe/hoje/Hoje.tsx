'use client';

import Link from 'next/link';
import { useId } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { diaDaSemana } from '@/lib/datas';
import { usePainel } from '@/lib/notas';
import { PEDIR_PARA, telaDaNotaDoDia } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';
import type { NotaDaLista } from '@/types/api';
import DataDoDia, { useDataDoDia } from '../DataDoDia';
import CartaoDaNota from '../notas/CartaoDaNota';
import styles from './Hoje.module.css';

const comQuantos = (titulo: string, quantos: number) => (quantos > 0 ? `${titulo} (${quantos})` : titulo);

function Notas({ titulo, notas }: { titulo: string; notas: NotaDaLista[] }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {comQuantos(titulo, notas.length)}
      </h2>
      {notas.length === 0 ? (
        <p>Nenhuma nota para este dia.</p>
      ) : (
        <Cartoes>
          {notas.map((nota) => (
            <CartaoDaNota key={nota.id} nota={nota} href={telaDaNotaDoDia(nota.id)} />
          ))}
        </Cartoes>
      )}
    </section>
  );
}

// Só do funcionário. A tela inicial do admin é Pedidos.
export default function Hoje() {
  const [data, setData] = useDataDoDia('data-de-hoje');
  const consulta = usePainel(data);
  // A escolhida ficou para trás, com a tela aberta por dias.
  if (data !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') setData('');

  return (
    <div className={styles.tela}>
      <DataDoDia rotulo="Data da entrega" data={data} hoje={consulta.data?.hoje} outro={{ nome: 'Amanhã', dia: consulta.data?.amanha }} onMudar={setData} />
      <Consulta consulta={consulta} textoAtualizando="Procurando...">
        {({ data: doDia, notas, atrasadas }) => (
          <>
            {atrasadas.length > 0 && <Notas titulo="Atrasadas" notas={atrasadas} />}
            <Notas titulo={`Notas de ${diaDaSemana(doDia)}`} notas={notas} />
          </>
        )}
      </Consulta>
      <AcaoDaTela>
        <Link href={PEDIR_PARA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Criar pedido para o cliente
        </Link>
      </AcaoDaTela>
    </div>
  );
}

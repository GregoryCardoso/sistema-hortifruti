'use client';

import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { porDia, useEntregas } from '@/lib/entregas';
import { SAIR_PARA_A_ROTA, telaDaEntrega } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { Entregas, NotaDaLista } from '@/types/api';
import CartaoDaNota from '../notas/CartaoDaNota';
import styles from './Entregas.module.css';

const Notas = ({ notas }: { notas: NotaDaLista[] }) => (
  <Cartoes>
    {notas.map((nota) => (
      <CartaoDaNota key={nota.id} nota={nota} href={telaDaEntrega(nota.id)} />
    ))}
  </Cartoes>
);

// Sem nota, a seção não aparece.
function Secao({ titulo, notas, children }: { titulo: string; notas: NotaDaLista[]; children?: ReactNode }) {
  const id = useId();
  if (notas.length === 0) return null;
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {`${titulo} (${notas.length})`}
      </h2>
      {children ?? <Notas notas={notas} />}
    </section>
  );
}

function Listas({ entregas }: { entregas: Entregas }) {
  const { emRota, paraSair, entreguesHoje } = entregas;
  // Uma caixa só: a nota também muda de uma seção para outra.
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.tela}>
      {emRota.length + paraSair.length + entreguesHoje.length === 0 && <p>Nenhuma nota para entregar. As notas aparecem aqui depois de emitidas.</p>}
      <Secao titulo="Em rota" notas={emRota} />
      <Secao titulo="Para sair" notas={paraSair}>
        {porDia(paraSair, entregas).map(({ titulo, notas }) => (
          <div key={titulo} className={styles.secao}>
            <h3 className={styles.dia}>{titulo}</h3>
            <Notas notas={notas} />
          </div>
        ))}
      </Secao>
      <Secao titulo="Entregues hoje" notas={entreguesHoje} />
    </div>
  );
}

export default function ListaDeEntregas() {
  const consulta = useEntregas();
  return (
    <>
      <Consulta consulta={consulta}>{(entregas) => <Listas entregas={entregas} />}</Consulta>
      {/* Também sem nota: aparecer depois mudaria o que está debaixo do dedo. */}
      <AcaoDaTela>
        <Link href={SAIR_PARA_A_ROTA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Sair para a rota
        </Link>
      </AcaoDaTela>
    </>
  );
}

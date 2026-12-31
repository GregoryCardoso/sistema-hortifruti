'use client';

import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import AguardandoEnvio from '@/components/AguardandoEnvio';
import { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { diaEHora } from '@/lib/datas';
import { porDia, SEM_COPIA, useEntregas, useEntregasEsperando, type EnvioDaEntrega } from '@/lib/entregas';
import { useQuemEntrou } from '@/lib/sessao';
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

// Com a entrega na fila, a nota sai das outras seções: não há outra foto para tirar.
function Listas({ entregas, esperando }: { entregas: Entregas; esperando: EnvioDaEntrega[] }) {
  const naFila = new Set(esperando.map(({ corpo }) => corpo.notaId));
  const foraDaFila = (notas: NotaDaLista[]) => notas.filter(({ id }) => !naFila.has(id));
  const [emRota, paraSair, entreguesHoje] = [foraDaFila(entregas.emRota), foraDaFila(entregas.paraSair), entregas.entreguesHoje];
  return (
    <div className={styles.tela}>
      {emRota.length + paraSair.length + entreguesHoje.length + esperando.length === 0 && <p>Nenhuma nota para entregar. As notas aparecem aqui depois de emitidas.</p>}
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

// Uma caixa só: a nota também muda de uma seção para outra.
function Caixa({ children }: { children: ReactNode }) {
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.tela}>
      {children}
    </div>
  );
}

function Tela({ usuarioId }: { usuarioId: string }) {
  const vista = useEntregas(usuarioId);
  const { lista, em, falha, semRede, refetch } = vista;
  const esperando = useEntregasEsperando(usuarioId, vista);
  return (
    <>
      {/* A primeira lista ainda não é uma mudança de lugar. */}
      <Caixa key={lista ? 'lista' : 'nada'}>
        <Consulta
          consulta={{ data: lista ?? undefined, error: falha, refetch }}
          textoAntiga={semRede ? `Sem internet. Lista vista em ${diaEHora(new Date(em).toISOString())}. Pode ter mudado.` : undefined}
          textoSemInternet={SEM_COPIA}
        >
          {(entregas) => <Listas entregas={entregas} esperando={esperando} />}
        </Consulta>
        <AguardandoEnvio envios={esperando} caminhoDe={(envio) => telaDaEntrega((envio as EnvioDaEntrega).corpo.notaId)} />
      </Caixa>
      {/* Também sem nota: aparecer depois mudaria o que está debaixo do dedo. */}
      <AcaoDaTela>
        <Link href={SAIR_PARA_A_ROTA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Sair para a rota
        </Link>
      </AcaoDaTela>
    </>
  );
}

export default function ListaDeEntregas() {
  const { usuario } = useQuemEntrou();
  return usuario ? <Tela key={usuario.id} usuarioId={usuario.id} /> : null;
}

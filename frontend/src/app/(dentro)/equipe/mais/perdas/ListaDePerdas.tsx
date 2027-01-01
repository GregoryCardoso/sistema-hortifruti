'use client';

import Link from 'next/link';
import { useId } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { nomeDoProduto } from '@/lib/coleta';
import { diaDaSemana, diaDoInstante, diaEMes, hora } from '@/lib/datas';
import { perdaEmTexto, usePerdas } from '@/lib/perdas';
import { mostrarQuantidade } from '@/lib/quantidade';
import { LANCAR_PERDA, telaDeAnularPerda, telaDeCorrigirPerda } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { Perda, Perdas } from '@/types/api';
import styles from './Perdas.module.css';

const comMaiuscula = (texto: string) => `${texto[0].toUpperCase()}${texto.slice(1)}`;

function Linha({ perda }: { perda: Perda }) {
  const { id, quantidade, motivo, lancadoEm, lancadoPor, anulacao } = perda;
  const acao = { prefetch: false, className: `${botao.button} ${botao.secundaria} ${styles.acao}` };
  const qual = `${perdaEmTexto(perda)}, ${hora(lancadoEm)}`;
  const Texto = anulacao ? 's' : 'span';
  return (
    <li className={styles.linha}>
      <span className={styles.nome}>{nomeDoProduto(perda)}</span>
      <Texto>{[mostrarQuantidade(quantidade), motivo].filter(Boolean).join(', ')}</Texto>
      <span>{`${hora(lancadoEm)}, ${lancadoPor}`}</span>
      {anulacao ? (
        <span className={styles.suave}>{`Anulada: ${anulacao.motivo}`}</span>
      ) : (
        <span className={styles.acoes}>
          <Link {...acao} href={telaDeCorrigirPerda(id)} aria-label={`Corrigir ${qual}`}>
            Corrigir
          </Link>
          <Link {...acao} href={telaDeAnularPerda(id)} aria-label={`Anular ${qual}`}>
            Anular
          </Link>
        </span>
      )}
    </li>
  );
}

function DoDia({ dia, hoje, perdas }: { dia: string; hoje: string; perdas: Perda[] }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {dia === hoje ? `Hoje, ${diaEMes(dia)}` : comMaiuscula(diaDaSemana(dia))}
      </h2>
      <ul className={styles.linhas}>
        {perdas.map((perda) => (
          <Linha key={perda.id} perda={perda} />
        ))}
      </ul>
    </section>
  );
}

function Lista({ lista: { hoje, perdas, temMais } }: { lista: Perdas }) {
  // O que chega pode pôr outro "Anular" debaixo do dedo.
  const toque = useToqueNaLinhaCerta();
  // A ordem do servidor já é a certa: do dia mais novo para o mais antigo.
  const dias = [...new Set(perdas.map(({ lancadoEm }) => diaDoInstante(lancadoEm)))];
  return (
    <div {...toque} className={styles.tela}>
      {perdas.length === 0 && <p>Nenhuma perda lançada.</p>}
      {dias.map((dia) => (
        <DoDia key={dia} dia={dia} hoje={hoje} perdas={perdas.filter(({ lancadoEm }) => diaDoInstante(lancadoEm) === dia)} />
      ))}
      {temMais && <p>Mostrando as 100 mais novas.</p>}
    </div>
  );
}

export default function ListaDePerdas() {
  const consulta = usePerdas();
  return (
    <>
      <Consulta consulta={consulta}>{(lista) => <Lista lista={lista} />}</Consulta>
      <AcaoDaTela>
        <Link href={LANCAR_PERDA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Lançar perda
        </Link>
      </AcaoDaTela>
    </>
  );
}

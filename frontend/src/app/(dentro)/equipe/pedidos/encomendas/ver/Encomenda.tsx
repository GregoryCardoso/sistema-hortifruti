'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId } from 'react';
import Consulta from '@/components/Consulta';
import { nomeDoProduto } from '@/lib/coleta';
import { diaDoInstante, diaEHora, diaEMes } from '@/lib/datas';
import { consultaDaEncomenda, encomendaSumiu, precoPorUnidade } from '@/lib/encomendas';
import { mostrarQuantidade } from '@/lib/quantidade';
import { telaDeCancelarEncomenda, telaDoPrecoDaEncomenda } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { EncomendaCompleta } from '@/types/api';
import { SECUNDARIA } from '../../../notas/PartesDaNota';
import styles from '../Encomendas.module.css';
import { EncomendaNaoEncontrada } from '../Partes';

function textoDeEncerrada({ situacao, cancelamento }: EncomendaCompleta): string {
  if (situacao === 'completa' || !cancelamento) return 'Chegou tudo.';
  return `Cancelada em ${diaEMes(diaDoInstante(cancelamento.em))}, por ${cancelamento.por}: ${cancelamento.motivo.replace(/\.$/, '')}.`;
}

function Chegadas({ chegadas }: Pick<EncomendaCompleta, 'chegadas'>) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        O que chegou
      </h2>
      {chegadas.length === 0 ? (
        <p>Nada ainda.</p>
      ) : (
        <ul className={styles.chegadas}>
          {chegadas.map(({ lancamentoId, quantidade, lancadoEm, lancadoPor, motivoAnulacao }) => {
            const texto = `${mostrarQuantidade(quantidade)}, ${diaEHora(lancadoEm)}, ${lancadoPor}`;
            return (
              <li key={lancamentoId}>
                {motivoAnulacao === null ? texto : <s>{texto}</s>}
                {motivoAnulacao !== null && <span className={styles.motivo}>{`Anulado: ${motivoAnulacao}`}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Detalhes({ encomenda }: { encomenda: EncomendaCompleta }) {
  const { id, fornecedor, fornecedorAtivo, quantidade, chegou, aChegar, situacao, precoCentavos, encomendadoEm, encomendadoPor, chegadas } = encomenda;
  const aberta = situacao === 'a_chegar';
  // O texto de cima pode quebrar com o que chega, e "Mudar preço" desceria para o lugar de "Cancelar o que falta".
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.tela}>
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{nomeDoProduto(encomenda)}</h2>
        <p>{`De ${fornecedor}`}</p>
        {!fornecedorAtivo && <span className={styles.etiqueta}>Desativado</span>}
        <p>{`Pedido ${mostrarQuantidade(quantidade)}. Chegou ${mostrarQuantidade(chegou)}${aberta ? `. Falta ${mostrarQuantidade(aChegar)}` : ''}`}</p>
        <p>{precoPorUnidade(encomenda)}</p>
        <p>{`Lançada em ${diaEHora(encomendadoEm)}, por ${encomendadoPor}`}</p>
      </div>
      {aberta ? (
        <div className={styles.secao}>
          <Link href={telaDoPrecoDaEncomenda(id)} prefetch={false} className={SECUNDARIA}>
            {precoCentavos === null ? 'Pôr preço' : 'Mudar preço'}
          </Link>
          <Link href={telaDeCancelarEncomenda(id)} prefetch={false} className={SECUNDARIA}>
            Cancelar o que falta
          </Link>
        </div>
      ) : (
        <p className={styles.aviso}>{textoDeEncerrada(encomenda)}</p>
      )}
      <Chegadas chegadas={chegadas} />
    </div>
  );
}

function Aberta({ id }: { id: string }) {
  const consulta = useQuery(consultaDaEncomenda(id));
  if (encomendaSumiu(consulta.error)) return <EncomendaNaoEncontrada />;
  return <Consulta consulta={consulta}>{(encomenda) => <Detalhes encomenda={encomenda} />}</Consulta>;
}

export default function Encomenda() {
  const id = useSearchParams().get('id');
  return id ? <Aberta key={id} id={id} /> : <EncomendaNaoEncontrada />;
}

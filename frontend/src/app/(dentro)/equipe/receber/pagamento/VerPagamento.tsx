'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { numeroDaNota } from '@/lib/pedidos';
import { consultaDoPagamento, valorEm } from '@/lib/recebimentos';
import { RECEBIDOS, telaDeEstornarRecebido, verNota } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';
import type { PagamentoAberto } from '@/types/api';
import styles from '../../mais/fornecedores/Fornecedor.module.css';
import { SECUNDARIA } from '../../notas/PartesDaNota';

export const pagamentoSumiu = (erro: Error | null) => erro instanceof ApiRequestError && erro.code === 'PAGAMENTO_NAO_ENCONTRADO';
export const PagamentoNaoEncontrado = () => <NaoEncontrado texto="Pagamento não encontrado." caminho={RECEBIDOS} acao="Ver recebidos" />;

export function CabecalhoDoPagamento({ pagamento: { cliente, valorCentavos, metodo, recebidoEm, recebidoPor } }: { pagamento: PagamentoAberto }) {
  return (
    <div className={styles.dados}>
      <h2 className={styles.titulo}>{cliente}</h2>
      <p className={styles.falta}>{valorEm(valorCentavos, metodo)}</p>
      <p>{`Recebido por ${recebidoPor} em ${diaEHora(recebidoEm)}`}</p>
    </div>
  );
}

function TelaDoPagamento({ pagamento }: { pagamento: PagamentoAberto }) {
  const { id, aplicacoes, sobraCentavos, estorno } = pagamento;
  return (
    <div className={styles.tela}>
      <CabecalhoDoPagamento pagamento={pagamento} />
      {estorno && <p className={styles.desativado}>{`Estornado em ${diaEHora(estorno.em)}, por ${estorno.por}. Motivo: ${estorno.motivo}`}</p>}
      <section className={styles.secao} aria-labelledby="usado-em">
        <h2 id="usado-em" className={styles.titulo}>
          Usado em
        </h2>
        <ul className={styles.linhas}>
          {aplicacoes.map(({ id: aplicacao, notaId, numero, valorCentavos, doCredito, por, em, desfeitaEm }) => (
            <li key={aplicacao} className={styles.linha}>
              <span className={styles.nome}>{desfeitaEm ? <s>{`${numeroDaNota(numero)}: ${reais(valorCentavos)}`}</s> : `${numeroDaNota(numero)}: ${reais(valorCentavos)}`}</span>
              {doCredito && <span>{`Do crédito, por ${por} em ${diaEHora(em)}`}</span>}
              {desfeitaEm && <span>Estornado</span>}
              <Link href={verNota(notaId)} prefetch={false} className={SECUNDARIA} aria-label={`Ver ${numeroDaNota(numero)}`}>
                Ver nota
              </Link>
            </li>
          ))}
        </ul>
        {sobraCentavos > 0 && <p>{`Sobra de crédito ${reais(sobraCentavos)}`}</p>}
      </section>
      {!estorno && (
        <Link href={telaDeEstornarRecebido(id)} prefetch={false} className={SECUNDARIA}>
          Estornar pagamento
        </Link>
      )}
    </div>
  );
}

function Aberto({ id }: { id: string }) {
  const consulta = useQuery(consultaDoPagamento(id));
  if (pagamentoSumiu(consulta.error)) return <PagamentoNaoEncontrado />;
  return <Consulta consulta={consulta}>{(pagamento) => <TelaDoPagamento pagamento={pagamento} />}</Consulta>;
}

export default function VerPagamento() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <PagamentoNaoEncontrado />;
}

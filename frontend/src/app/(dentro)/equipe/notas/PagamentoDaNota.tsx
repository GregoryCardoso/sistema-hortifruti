import Link from 'next/link';
import { useId } from 'react';
import { diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { NOME_DA_SITUACAO_DO_PAGAMENTO, valorEm } from '@/lib/recebimentos';
import { telaDeReceberNota, verPagamento } from '@/lib/telas';
import type { NotaDoDia, PagamentoDaNota as Pagamento } from '@/types/api';
import { SECUNDARIA } from './PartesDaNota';
import styles from './Notas.module.css';

function Um({ pagamento: { pagamentoId, valorCentavos, valorDoPagamentoCentavos, metodo, recebidoEm, recebidoPor, doCredito, em, desfeitaEm } }: { pagamento: Pagamento }) {
  const valor = valorEm(valorCentavos, metodo);
  return (
    <li className={styles.item}>
      <span className={styles.nome}>{desfeitaEm ? <s>{valor}</s> : valor}</span>
      {desfeitaEm && <span className={styles.etiqueta}>{`Estornado em ${diaEHora(desfeitaEm)}`}</span>}
      <span>{`Recebido por ${recebidoPor} em ${diaEHora(recebidoEm)}`}</span>
      {doCredito && <span>{`Crédito usado em ${diaEHora(em)}`}</span>}
      {valorDoPagamentoCentavos !== valorCentavos && <span>{`De um pagamento de ${reais(valorDoPagamentoCentavos)}`}</span>}
      <Link href={verPagamento(pagamentoId)} prefetch={false} className={SECUNDARIA} aria-label={`Ver pagamento de ${valor}, em ${diaEHora(recebidoEm)}`}>
        Ver pagamento
      </Link>
    </li>
  );
}

// Só em nota entregue (RN29). `pagamentos` só vem para o admin.
export default function PagamentoDaNota({ nota: { id: notaId, status, situacaoPagamento, pagoCentavos, saldoCentavos }, pagamentos = [] }: { nota: Omit<NotaDoDia, 'pedidos'>; pagamentos?: Pagamento[] }) {
  const id = useId();
  if (status !== 'entregue' || !situacaoPagamento) return null;
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        Pagamento
      </h2>
      <p className={styles.etiqueta}>{NOME_DA_SITUACAO_DO_PAGAMENTO[situacaoPagamento]}</p>
      {pagoCentavos > 0 && <p>{`Pago ${reais(pagoCentavos)}`}</p>}
      {saldoCentavos > 0 && <p>{`Falta ${reais(saldoCentavos)}`}</p>}
      {pagamentos.length > 0 && (
        <ul className={styles.itens}>
          {pagamentos.map((pagamento, i) => (
            <Um key={i} pagamento={pagamento} />
          ))}
        </ul>
      )}
      {saldoCentavos > 0 && (
        <Link href={telaDeReceberNota(notaId)} prefetch={false} className={SECUNDARIA}>
          Receber
        </Link>
      )}
    </section>
  );
}

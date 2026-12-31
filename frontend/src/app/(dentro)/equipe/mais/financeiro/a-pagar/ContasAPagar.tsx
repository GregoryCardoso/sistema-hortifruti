'use client';

import Link from 'next/link';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import { contaEmTexto, textoSemPreco } from '@/lib/contaDoFornecedor';
import { diaMesEAno } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useFinanceiroAPagar } from '@/lib/financeiro';
import { verFornecedor, verLancamento } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { FinanceiroAPagar } from '@/types/api';
import { SECUNDARIA } from '../../../notas/PartesDaNota';
import styles from '../../fornecedores/Fornecedor.module.css';

// O que foi pago em outro aparelho some do meio: o toque vale para a linha certa, ou para nada.
function Lista({ totalCentavos, despesas, fornecedores }: FinanceiroAPagar) {
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.tela}>
      <div className={styles.dados}>
        <p>Total a pagar</p>
        <p className={styles.falta}>{reais(totalCentavos)}</p>
      </div>
      {despesas.length === 0 && fornecedores.length === 0 && <p>Nada a pagar.</p>}
      {despesas.length > 0 && (
        <section aria-labelledby="despesas-a-pagar" className={styles.secao}>
          <h2 id="despesas-a-pagar" className={styles.titulo}>
            Despesas
          </h2>
          <Cartoes>
            {despesas.map(({ id, categoria, valorCentavos, data, descricao }) => (
              <Cartao
                key={id}
                titulo={categoria}
                destaque={reais(valorCentavos)}
                detalhes={[diaMesEAno(data), descricao]}
                acao={
                  <Link href={verLancamento(id)} prefetch={false} className={SECUNDARIA} aria-label={`Marcar como paga: ${categoria}, ${reais(valorCentavos)}`}>
                    Marcar como paga
                  </Link>
                }
              />
            ))}
          </Cartoes>
        </section>
      )}
      {fornecedores.length > 0 && (
        <section aria-labelledby="fornecedores-a-pagar" className={styles.secao}>
          <h2 id="fornecedores-a-pagar" className={styles.titulo}>
            Fornecedores
          </h2>
          <Cartoes>
            {fornecedores.map(({ id, nome, faltaPagarCentavos, semPreco }) => (
              <Cartao key={id} href={verFornecedor(id)} titulo={nome} detalhes={[contaEmTexto({ faltaPagarCentavos, semPreco }), semPreco > 0 ? textoSemPreco(semPreco) : null]} />
            ))}
          </Cartoes>
        </section>
      )}
    </div>
  );
}

export default function ContasAPagar() {
  return <Consulta consulta={useFinanceiroAPagar()}>{(aPagar) => <Lista {...aPagar} />}</Consulta>;
}

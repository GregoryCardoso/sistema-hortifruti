'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import Consulta from '@/components/Consulta';
import { diaMesEAno } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useFinanceiroAReceber } from '@/lib/financeiro';
import { useOrigemDaNota } from '@/lib/notas';
import { numeroDaNota } from '@/lib/pedidos';
import { A_RECEBER, telaDeReceber, verNota } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { ClienteQueDeve, FinanceiroAReceber } from '@/types/api';
import { SECUNDARIA } from '../../../notas/PartesDaNota';
import fornecedor from '../../fornecedores/Fornecedor.module.css';
import styles from '../Financeiro.module.css';
import LinkComValor from '../LinkComValor';

function Cliente({ cliente: { id, nome, ativo, saldoCentavos, creditoCentavos, notas } }: { cliente: ClienteQueDeve }) {
  return (
    <li className={`${fornecedor.linha} ${styles.links}`}>
      <div className={fornecedor.dados}>
        <h2 className={fornecedor.titulo}>{nome}</h2>
        {!ativo && <p>Cliente desativado</p>}
        <p className={fornecedor.falta}>{reais(saldoCentavos)}</p>
        {creditoCentavos > 0 && <p>{`Crédito ${reais(creditoCentavos)}`}</p>}
      </div>
      {notas.map((nota) => (
        <LinkComValor key={nota.id} href={verNota(nota.id)} nome={`${numeroDaNota(nota.numero)}, ${diaMesEAno(nota.dataEntrega)}`} centavos={nota.saldoCentavos} />
      ))}
      <Link href={telaDeReceber(id)} prefetch={false} className={SECUNDARIA} aria-label={`Receber de ${nome}`}>
        Receber
      </Link>
    </li>
  );
}

// Um pagamento lançado em outro aparelho tira linhas do meio: o toque vale para a certa, ou para nada.
function Lista({ totalCentavos, creditoCentavos, clientes }: FinanceiroAReceber) {
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={fornecedor.tela}>
      <div className={fornecedor.dados}>
        <p>Total a receber</p>
        <p className={fornecedor.falta}>{reais(totalCentavos)}</p>
        <dl className={fornecedor.totais}>
          <div className={fornecedor.total}>
            <dt>Crédito dos clientes</dt>
            <dd>{reais(creditoCentavos)}</dd>
          </div>
        </dl>
        <p className={fornecedor.suave}>O crédito não está descontado do total.</p>
      </div>
      {clientes.length === 0 ? (
        <p>Ninguém está devendo.</p>
      ) : (
        <ul className={fornecedor.linhas}>
          {clientes.map((cliente) => (
            <Cliente key={cliente.id} cliente={cliente} />
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ClientesQueDevem() {
  const [, setOrigem] = useOrigemDaNota();
  // A nota aberta daqui volta para cá.
  useEffect(() => {
    setOrigem(A_RECEBER);
  }, [setOrigem]);
  return <Consulta consulta={useFinanceiroAReceber()}>{(aReceber) => <Lista {...aReceber} />}</Consulta>;
}

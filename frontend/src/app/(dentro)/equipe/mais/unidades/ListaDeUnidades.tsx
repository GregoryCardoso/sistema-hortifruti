'use client';

import Link from 'next/link';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { useUnidades } from '@/lib/catalogo';
import { UNIDADES } from '@/lib/telas';
import type { Unidade } from '@/types/api';
import styles from '../lista.module.css';

function Lista({ unidades }: { unidades: Unidade[] }) {
  return (
    <Cartoes>
      {unidades.map(({ id, nome, ativo }) => (
        <Cartao key={id} href={`${UNIDADES}editar/?id=${id}`} titulo={nome} desativado={!ativo} />
      ))}
    </Cartoes>
  );
}

export default function ListaDeUnidades() {
  const consulta = useUnidades();
  return (
    <>
      <Consulta consulta={consulta}>
        {(unidades) => {
          const ativas = unidades.filter((unidade) => unidade.ativo);
          const desativadas = unidades.filter((unidade) => !unidade.ativo);
          return (
            <div className={styles.lista}>
              {unidades.length === 0 && <p className={styles.vazia}>Nenhuma unidade cadastrada.</p>}
              {ativas.length > 0 && <Lista unidades={ativas} />}
              {desativadas.length > 0 && (
                <>
                  <h2 className={styles.secao}>Desativadas</h2>
                  <Lista unidades={desativadas} />
                </>
              )}
            </div>
          );
        }}
      </Consulta>
      <AcaoDaTela>
        <Link href={`${UNIDADES}nova/`} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Nova unidade
        </Link>
      </AcaoDaTela>
    </>
  );
}

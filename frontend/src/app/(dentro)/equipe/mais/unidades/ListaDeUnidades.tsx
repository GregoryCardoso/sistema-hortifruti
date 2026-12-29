'use client';

import Link from 'next/link';
import AcaoDaTela from '@/components/AcaoDaTela';
import AtivosEDesativados from '@/components/AtivosEDesativados';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { ACEITA_QUEBRADA, useUnidades } from '@/lib/catalogo';
import { UNIDADES } from '@/lib/telas';
import type { Unidade } from '@/types/api';
import styles from '../lista.module.css';

function Lista({ unidades }: { unidades: Unidade[] }) {
  return (
    <Cartoes>
      {unidades.map(({ id, nome, ativo, aceitaFracao }) => (
        <Cartao key={id} href={`${UNIDADES}editar/?id=${id}`} titulo={nome} detalhes={[aceitaFracao ? ACEITA_QUEBRADA : null]} desativado={!ativo} />
      ))}
    </Cartoes>
  );
}

export default function ListaDeUnidades() {
  const consulta = useUnidades();
  return (
    <>
      <Consulta consulta={consulta}>
        {(unidades) => (
          <div className={styles.lista}>
            {unidades.length === 0 && <p className={styles.vazia}>Nenhuma unidade cadastrada.</p>}
            <AtivosEDesativados itens={unidades} titulo="Desativadas">
              {(grupo) => <Lista unidades={grupo} />}
            </AtivosEDesativados>
          </div>
        )}
      </Consulta>
      <AcaoDaTela>
        <Link href={`${UNIDADES}nova/`} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Nova unidade
        </Link>
      </AcaoDaTela>
    </>
  );
}

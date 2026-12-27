'use client';

import Link from 'next/link';
import AcaoDaTela from '@/components/AcaoDaTela';
import Consulta from '@/components/Consulta';
import ListaDePessoas from '@/components/ListaDePessoas';
import botao from '@/components/ui/Button.module.css';
import { useEquipe } from '@/lib/cadastros';
import { PESSOAS_DA_EQUIPE } from '@/lib/telas';
import styles from '../lista.module.css';

export default function ListaDaEquipe() {
  const consulta = useEquipe();
  return (
    <>
      <Consulta consulta={consulta}>
        {(pessoas) => (
          <div className={styles.lista}>
            <ListaDePessoas pessoas={pessoas} abrir={({ id }) => `${PESSOAS_DA_EQUIPE}editar/?id=${encodeURIComponent(id)}`} />
          </div>
        )}
      </Consulta>
      <AcaoDaTela>
        <Link href={`${PESSOAS_DA_EQUIPE}nova/`} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Nova pessoa
        </Link>
      </AcaoDaTela>
    </>
  );
}

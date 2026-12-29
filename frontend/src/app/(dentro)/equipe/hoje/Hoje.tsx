'use client';

import { useId } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import EmConstrucao from '@/components/EmConstrucao';
import { diaDaSemana } from '@/lib/datas';
import { useItensAguardando } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { useQuemEntrou } from '@/lib/sessao';
import { telaDeResolver } from '@/lib/telas';
import styles from './Hoje.module.css';

function ItensAguardando() {
  const consulta = useItensAguardando();
  const id = useId();
  const quantos = consulta.data?.length ?? 0;
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {quantos > 0 ? `Itens aguardando (${quantos})` : 'Itens aguardando'}
      </h2>
      <Consulta consulta={consulta}>
        {(itens) =>
          itens.length === 0 ? (
            <p>Nenhum item aguardando.</p>
          ) : (
            <Cartoes>
              {itens.map(({ id: itemId, nome, quantidade, unidade, cliente, dataEntrega, observacao }) => (
                <Cartao
                  key={itemId}
                  href={telaDeResolver(itemId)}
                  titulo={`${nome}, ${mostrarQuantidade(quantidade)} ${unidade}`}
                  detalhes={[cliente, `Entrega ${diaDaSemana(dataEntrega)}`, observacao && `Observação: ${observacao}`]}
                />
              ))}
            </Cartoes>
          )
        }
      </Consulta>
    </section>
  );
}

// O funcionário não resolve itens, e o resto do painel ainda não existe.
export default function Hoje() {
  const { usuario } = useQuemEntrou();
  if (!usuario) return null;
  if (usuario.papel !== 'admin') return <EmConstrucao />;
  return (
    <div className={styles.tela}>
      <ItensAguardando />
      <p>As notas do dia ainda não estão prontas.</p>
    </div>
  );
}

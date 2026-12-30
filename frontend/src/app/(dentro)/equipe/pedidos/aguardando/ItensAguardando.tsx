'use client';

import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import { diaDaSemana } from '@/lib/datas';
import { useItensAguardando } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { telaDeResolver } from '@/lib/telas';
import styles from '../Pedidos.module.css';

// Os escritos à mão que o admin ainda não resolveu.
export default function ItensAguardando() {
  const consulta = useItensAguardando();
  return (
    <div className={styles.secao}>
      <p>De todas as datas.</p>
      <Consulta consulta={consulta}>
        {(itens) =>
          itens.length === 0 ? (
            <p>Nenhum item aguardando.</p>
          ) : (
            <Cartoes>
              {itens.map(({ id, nome, quantidade, unidade, cliente, dataEntrega, observacao }) => (
                <Cartao
                  key={id}
                  href={telaDeResolver(id)}
                  titulo={`${nome}, ${mostrarQuantidade(quantidade)} ${unidade}`}
                  detalhes={[cliente, `Entrega ${diaDaSemana(dataEntrega)}`, observacao && `Observação: ${observacao}`]}
                />
              ))}
            </Cartoes>
          )
        }
      </Consulta>
    </div>
  );
}

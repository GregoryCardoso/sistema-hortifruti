'use client';

import Link from 'next/link';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { diaDaSemana } from '@/lib/datas';
import { NOME_DA_SITUACAO, quantosItens, textosDoTotal, usePedidos } from '@/lib/pedidos';
import { CATALOGO, verPedido } from '@/lib/telas';
import styles from './Pedidos.module.css';

// O tanto que a API devolve.
const MAIS_NOVOS = 50;

export default function ListaDePedidos() {
  const consulta = usePedidos();
  return (
    <Consulta consulta={consulta}>
      {(pedidos) =>
        pedidos.length === 0 ? (
          <div className={styles.tela}>
            <p>Você ainda não fez nenhum pedido.</p>
            <Link href={CATALOGO} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
              Ver catálogo
            </Link>
          </div>
        ) : (
          <div className={styles.secao}>
            <Cartoes>
              {pedidos.map((pedido) => (
                <Cartao
                  key={pedido.id}
                  href={verPedido(pedido.id)}
                  titulo={`Entrega ${diaDaSemana(pedido.dataEntrega)}`}
                  detalhes={[pedido.pelaEquipe ? 'Feito por nossa equipe' : null, pedido.endereco, quantosItens(pedido.quantosItens), ...textosDoTotal(pedido)]}
                  etiquetas={[NOME_DA_SITUACAO[pedido.situacao]]}
                />
              ))}
            </Cartoes>
            {pedidos.length >= MAIS_NOVOS && <p>{`Aparecem os ${MAIS_NOVOS} pedidos mais novos.`}</p>}
          </div>
        )
      }
    </Consulta>
  );
}

'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import { useFiltrosDosPedidos, usePedidosPorProduto } from '@/lib/notas';
import { mostrarQuantidade } from '@/lib/quantidade';
import { ESTOQUE, telaDeEncomendar } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { PedidosPorProduto } from '@/types/api';
import { SECUNDARIA } from '../../notas/PartesDaNota';
import FiltroDeData from '../FiltroDeData';
import styles from '../Pedidos.module.css';

function Soma({ soma: { aguardando, linhas }, data }: { soma: PedidosPorProduto; data: string }) {
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.secao}>
      {aguardando > 0 && <p className={styles.fora}>{aguardando === 1 ? '1 item aguardando não entra na soma.' : `${aguardando} itens aguardando não entram na soma.`}</p>}
      {linhas.length === 0 ? (
        <p>{data ? 'Nenhum item para somar neste dia.' : 'Nenhum item para somar.'}</p>
      ) : (
        <Cartoes>
          {linhas.map(({ tipo, id, nome, unidade, unidadeId, conteudo, total, clientes, aChegar }) => (
            <Cartao
              key={id}
              titulo={`${nome}, ${unidade}${conteudo ? ` (${conteudo})` : ''}`}
              destaque={`${mostrarQuantidade(total)}, de ${clientes} ${clientes === 1 ? 'cliente' : 'clientes'}`}
              detalhes={[aChegar > 0 ? `A chegar: ${mostrarQuantidade(aChegar)}` : null]}
              etiquetas={tipo === 'escrito' ? ['Só desta vez'] : []}
              acao={
                <Link href={telaDeEncomendar({ tipo, id, nome, unidadeId })} prefetch={false} aria-label={`Encomendar ${nome}, ${unidade}`} className={SECUNDARIA}>
                  Encomendar
                </Link>
              }
            />
          ))}
        </Cartoes>
      )}
    </div>
  );
}

// O que está em Pedidos, somado por produto e unidade. A data é a de lá, e a escolhida aqui vale também na volta.
export default function PorProduto() {
  const [guardados, guardar] = useFiltrosDosPedidos();
  // O campo usa o estado, que muda na hora.
  const [data, setData] = useState(guardados.data);
  const campo = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.tela}>
      <div className={styles.secao}>
        <Link href={ESTOQUE} prefetch={false} className={SECUNDARIA}>
          Ver estoque
        </Link>
        <p>Só os pedidos que ainda não viraram nota emitida, de todos os clientes.</p>
        <p>A chegar é a soma de todas as encomendas, de qualquer data.</p>
        <FiltroDeData
          campo={campo}
          data={data}
          onMudar={(nova) => {
            setData(nova);
            // Os atrasados são de todas as datas.
            guardar((atuais) => ({ ...atuais, data: nova, atrasados: false }));
          }}
        />
      </div>
      <Consulta consulta={usePedidosPorProduto(data)}>{(soma) => <Soma key={data} soma={soma} data={data} />}</Consulta>
    </div>
  );
}

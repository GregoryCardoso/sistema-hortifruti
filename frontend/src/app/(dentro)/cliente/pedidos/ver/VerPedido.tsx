'use client';

import { useSearchParams } from 'next/navigation';
import { useId } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { NOME_DA_SITUACAO, textosDoTotal, usePedido } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { PEDIDOS, verPedido } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';
import type { ItemDoPedido, Pedido } from '@/types/api';
import styles from '../Pedidos.module.css';

function Item({ item: { nome, unidade, conteudo, quantidade, precoCentavos, subtotalCentavos } }: { item: ItemDoPedido }) {
  const deQue = conteudo ? `${unidade} (${conteudo})` : unidade;
  const conta = precoCentavos === null ? mostrarQuantidade(quantidade) : `${mostrarQuantidade(quantidade)} × ${reais(precoCentavos)}`;
  return (
    <li className={styles.item}>
      <span className={styles.nome}>{nome}</span>
      <span>{`${deQue}: ${conta}`}</span>
      <span>{subtotalCentavos === null ? 'Preço a confirmar' : reais(subtotalCentavos)}</span>
    </li>
  );
}

function TelaDoPedido({ pedido }: { pedido: Pedido }) {
  const { criadoEm, dataEntrega, endereco, notaNumero, situacao, observacao, itens, outrosPedidos } = pedido;
  const id = useId();
  return (
    <div className={styles.tela}>
      <div className={styles.dados}>
        <p className={styles.etiqueta}>{NOME_DA_SITUACAO[situacao]}</p>
        <h2 className={styles.titulo}>{`Nota ${String(notaNumero).padStart(4, '0')}`}</h2>
        <p>{`Entrega ${diaDaSemana(dataEntrega)}`}</p>
        <p>{endereco}</p>
        <p>{`Enviado em ${diaEHora(criadoEm)}`}</p>
      </div>
      <section aria-labelledby={`${id}-itens`}>
        <h2 id={`${id}-itens`} className={styles.titulo}>
          Itens
        </h2>
        <ul className={styles.itens}>
          {itens.map((item) => (
            <Item key={item.id} item={item} />
          ))}
        </ul>
      </section>
      {observacao && <p>{`Observação: ${observacao}`}</p>}
      <div className={styles.total}>
        {textosDoTotal(pedido).map((texto) => (
          <p key={texto}>{texto}</p>
        ))}
        <p className={styles.suave}>Controle interno, sem valor fiscal</p>
      </div>
      {outrosPedidos.length > 0 && (
        <section aria-labelledby={`${id}-outros`} className={styles.secao}>
          <h2 id={`${id}-outros`} className={styles.titulo}>
            Vai junto na mesma entrega:
          </h2>
          <Cartoes>
            {outrosPedidos.map((outro) => (
              <Cartao key={outro.id} href={verPedido(outro.id)} titulo={`Pedido de ${diaEHora(outro.criadoEm)}`} />
            ))}
          </Cartoes>
        </section>
      )}
    </div>
  );
}

const naoEncontrado = <NaoEncontrado texto="Pedido não encontrado." caminho={PEDIDOS} acao="Ver pedidos" />;

function Aberto({ id }: { id: string }) {
  const consulta = usePedido(id);
  if (consulta.error instanceof ApiRequestError && consulta.error.code === 'PEDIDO_NAO_ENCONTRADO') return naoEncontrado;
  return (
    <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar. O pedido pode ter mudado.">
      {(pedido) => <TelaDoPedido pedido={pedido} />}
    </Consulta>
  );
}

export default function VerPedido() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : naoEncontrado;
}

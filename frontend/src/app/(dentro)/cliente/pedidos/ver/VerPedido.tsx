'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Confirmacao from '@/components/Confirmacao';
import FotoDaEntrega from '@/components/FotoDaEntrega';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { diaDaSemana, diaDaSemanaEHora, diaEHora, diaEMes } from '@/lib/datas';
import { useGravacao } from '@/lib/envio';
import {
  consultaDoPedido, MUDA_COM_PEDIDO, NOME_DA_SITUACAO, numeroDaNota, temOQueAlterar, textoDoMotivo, textosDoTotal, usePedido,
} from '@/lib/pedidos';
import { PEDIDOS, telaDaMinhaNota, telaDeAlterar, verPedido } from '@/lib/telas';
import { cancelarPedido } from '@/services/api';
import type { Pedido } from '@/types/api';
import ItemDoCliente from '../ItemDoCliente';
import styles from '../Pedidos.module.css';
import { PedidoNaoEncontrado, pedidoSumiu } from '../PedidoNaoEncontrado';

// Cancelado, volta para a lista, onde ele aparece com a situação nova.
function Mudar({ pedido: { id, alterarAte, itens } }: { pedido: Pedido }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PEDIDOS, muda: MUDA_COM_PEDIDO });
  const client = useQueryClient();
  // O prazo acabou com a tela aberta. Só ao fechar a pergunta: antes, a mensagem sumiria junto com ela.
  const conferir = () => {
    if (erro?.code === 'PEDIDO_FECHADO') void client.invalidateQueries({ queryKey: consultaDoPedido(id).queryKey });
  };
  const cancelar = () => gravar({ acao: () => cancelarPedido(id), aviso: 'Pedido cancelado.', sujeito: 'O pedido', feito: 'cancelado' });
  return (
    <div className={styles.secao}>
      <p>{`Você pode mudar até ${diaDaSemanaEHora(alterarAte)}.`}</p>
      {temOQueAlterar(itens) && (
        <Link href={telaDeAlterar(id)} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
          Alterar pedido
        </Link>
      )}
      <Confirmacao
        gatilho="Cancelar pedido"
        pergunta="Cancelar este pedido?"
        explicacao="Os outros pedidos desta entrega continuam."
        acao="Sim, cancelar"
        enviando={enviando}
        erro={erro?.message}
        onAbrir={limparErro}
        onFechar={conferir}
        onConfirmar={cancelar}
      />
    </div>
  );
}

function TelaDoPedido({ pedido }: { pedido: Pedido }) {
  const { criadoEm, pelaEquipe, dataEntrega, dataMudou, endereco, notaNumero, situacao, motivoCancelamento, observacao, itens, outrosPedidos, notaId } = pedido;
  const id = useId();
  return (
    <div className={styles.tela}>
      <div className={styles.dados}>
        <p className={styles.etiqueta}>{NOME_DA_SITUACAO[situacao]}</p>
        {motivoCancelamento && <p>{textoDoMotivo(motivoCancelamento)}</p>}
        <h2 className={styles.titulo}>{numeroDaNota(notaNumero)}</h2>
        <p>{`Entrega ${diaDaSemana(dataEntrega)}`}</p>
        {dataMudou && <p>{`A entrega mudou de ${diaEMes(dataMudou.de)} para ${diaEMes(dataMudou.para)}.`}</p>}
        <p>{endereco}</p>
        <p>{`${pelaEquipe ? 'Feito por nossa equipe' : 'Enviado'} em ${diaEHora(criadoEm)}`}</p>
      </div>
      <FotoDaEntrega entrega={pedido} />
      {notaId && (
        <Link href={telaDaMinhaNota(notaId)} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
          Ver a nota
        </Link>
      )}
      <section aria-labelledby={`${id}-itens`}>
        <h2 id={`${id}-itens`} className={styles.titulo}>
          Itens
        </h2>
        <ul className={styles.itens}>
          {itens.map((item) => (
            <ItemDoCliente key={item.id} item={item} cancelado={situacao === 'cancelado'} pelaEquipe={pelaEquipe} />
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
      {pedido.podeAlterar && <Mudar pedido={pedido} />}
    </div>
  );
}

function Aberto({ id }: { id: string }) {
  const consulta = usePedido(id);
  if (pedidoSumiu(consulta.error)) return <PedidoNaoEncontrado />;
  return (
    <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar. O pedido pode ter mudado.">
      {(pedido) => <TelaDoPedido pedido={pedido} />}
    </Consulta>
  );
}

export default function VerPedido() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <PedidoNaoEncontrado />;
}

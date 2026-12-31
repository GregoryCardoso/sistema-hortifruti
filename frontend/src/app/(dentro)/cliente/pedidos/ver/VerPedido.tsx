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
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import {
  consultaDoPedido, foiRemovido, MUDA_COM_PEDIDO, NOME_DA_SITUACAO, numeroDaNota, temOQueAlterar, textoDaMudanca, textoDoMotivo, textosDoTotal, usePedido,
} from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { PEDIDOS, telaDeAlterar, verPedido } from '@/lib/telas';
import { cancelarPedido } from '@/services/api';
import type { ItemDoPedido, Pedido } from '@/types/api';
import styles from '../Pedidos.module.css';
import { PedidoNaoEncontrado, pedidoSumiu } from '../PedidoNaoEncontrado';

// `pelaEquipe`: não foi o cliente que pediu nem escreveu.
function Item({ item, cancelado, pelaEquipe }: { item: ItemDoPedido; cancelado: boolean; pelaEquipe: boolean }) {
  const { nome, unidade, conteudo, quantidade, precoCentavos, subtotalCentavos, situacao, produtoUnidadeId, nomeDigitado, observacao, motivoDaRecusa, quantidadePedida, mudancas } = item;
  const removido = foiRemovido(item);
  const pediu = `${pelaEquipe ? 'Pedido:' : 'Você pediu'} ${mostrarQuantidade(quantidadePedida)}.`;
  const deQue = conteudo ? `${unidade} (${conteudo})` : unidade;
  const conta = precoCentavos === null ? mostrarQuantidade(quantidade) : `${mostrarQuantidade(quantidade)} × ${reais(precoCentavos)}`;
  return (
    <li className={styles.item}>
      <span className={styles.nome}>{nome}</span>
      {produtoUnidadeId && nomeDigitado && nomeDigitado !== nome && <span>{`${pelaEquipe ? 'Escrito no pedido' : 'Você escreveu'}: ${nomeDigitado}`}</span>}
      <span>{removido ? deQue : `${deQue}: ${conta}`}</span>
      {observacao && <span>{`Observação: ${observacao}`}</span>}
      {situacao === 'aguardando' && !cancelado && <span className={styles.etiqueta}>Aguardando confirmação</span>}
      {situacao === 'recusado' ? (
        <>
          <span className={styles.etiqueta}>Não atendido</span>
          {motivoDaRecusa && <span>{`Motivo: ${motivoDaRecusa}`}</span>}
        </>
      ) : removido ? (
        <>
          <span className={styles.etiqueta}>Removido</span>
          <span>{pediu}</span>
        </>
      ) : (
        <span>{subtotalCentavos === null ? 'Preço a confirmar' : reais(subtotalCentavos)}</span>
      )}
      {/* RN09. O motivo do não atendido já está acima. */}
      {situacao !== 'recusado' && (
        <>
          {!removido && quantidade !== quantidadePedida && <span>{`${pediu} Ficou ${mostrarQuantidade(quantidade)}.`}</span>}
          {mudancas.map((mudanca, i) => (
            <span key={i}>{textoDaMudanca(mudanca)}</span>
          ))}
        </>
      )}
    </li>
  );
}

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
  const { criadoEm, pelaEquipe, dataEntrega, dataMudou, endereco, notaNumero, situacao, motivoCancelamento, observacao, itens, outrosPedidos } = pedido;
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
      <section aria-labelledby={`${id}-itens`}>
        <h2 id={`${id}-itens`} className={styles.titulo}>
          Itens
        </h2>
        <ul className={styles.itens}>
          {itens.map((item) => (
            <Item key={item.id} item={item} cancelado={situacao === 'cancelado'} pelaEquipe={pelaEquipe} />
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

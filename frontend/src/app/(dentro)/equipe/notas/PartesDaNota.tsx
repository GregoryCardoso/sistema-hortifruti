// O que a nota mostra igual para o admin e para o funcionário. Os botões são só do admin: quem chama é que os põe.
import Link from 'next/link';
import { useId, type ReactNode, type Ref } from 'react';
import botao from '@/components/ui/Button.module.css';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { NOME_DO_STATUS } from '@/lib/notas';
import { foiRemovido, numeroDaNota, textoDaMudanca, textoDoMotivo, textosDoTotal } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { telaDeEditarItem, telaDeResolver } from '@/lib/telas';
import type { ItemDoPedido, NotaDoDia, PedidoDoDia } from '@/types/api';
import styles from './Notas.module.css';

export const SECUNDARIA = `${botao.button} ${botao.secundaria}`;

export function CabecalhoDaNota({ nota, titulo }: { nota: NotaDoDia; titulo?: Ref<HTMLHeadingElement> }) {
  const { numero, cliente, dataEntrega, endereco, status, motivoCancelamento } = nota;
  return (
    <div className={styles.dados}>
      <p className={styles.etiqueta}>{NOME_DO_STATUS[status]}</p>
      <h2 ref={titulo} tabIndex={-1} className={styles.titulo}>
        {numeroDaNota(numero)}
      </h2>
      {motivoCancelamento && <p>{textoDoMotivo(motivoCancelamento)}</p>}
      <p>{cliente}</p>
      <p>{`Entrega ${diaDaSemana(dataEntrega)}`}</p>
      <p>{endereco}</p>
    </div>
  );
}

// `vale`: nem o pedido nem a nota foram cancelados. Com `editarNa`, o id da nota, o item ganha os botões.
type DoItem = { item: ItemDoPedido; vale: boolean; editarNa?: string };

function Item({ item, vale, editarNa }: DoItem) {
  const { id, nome, unidade, conteudo, quantidade, quantidadePedida, precoCentavos, subtotalCentavos, situacao, produtoUnidadeId, nomeDigitado, observacao, motivoDaRecusa, mudancas } = item;
  const deQue = conteudo ? `${unidade} (${conteudo})` : unidade;
  const conta = precoCentavos === null ? mostrarQuantidade(quantidade) : `${mostrarQuantidade(quantidade)} × ${reais(precoCentavos)}`;
  const removido = foiRemovido(item);
  const pedido = `Pedido: ${mostrarQuantidade(quantidadePedida)}.`;
  const doBotao = `: ${nome}, ${unidade}`;
  return (
    <li className={styles.item}>
      <span className={styles.nome}>{nome}</span>
      {produtoUnidadeId && nomeDigitado && nomeDigitado !== nome && <span>{`O cliente escreveu: ${nomeDigitado}`}</span>}
      <span>{removido ? deQue : `${deQue}: ${conta}`}</span>
      {observacao && <span>{`Observação: ${observacao}`}</span>}
      {situacao === 'aguardando' && vale && <span className={styles.etiqueta}>Aguardando confirmação</span>}
      {situacao === 'recusado' && (
        <>
          <span className={styles.etiqueta}>Não atendido</span>
          {motivoDaRecusa && <span>{textoDoMotivo(motivoDaRecusa)}</span>}
        </>
      )}
      {situacao === 'ok' && removido && (
        <>
          <span className={styles.etiqueta}>Removido</span>
          <span>{pedido}</span>
        </>
      )}
      {situacao === 'ok' && !removido && (
        <>
          <span>{subtotalCentavos === null ? 'Sem preço' : reais(subtotalCentavos)}</span>
          {quantidade !== quantidadePedida && <span>{`${pedido} Ficou: ${mostrarQuantidade(quantidade)}.`}</span>}
        </>
      )}
      {situacao === 'ok' &&
        mudancas.map((mudanca, i) => (
          <span key={i} className={styles.suave}>{`${textoDaMudanca(mudanca)} ${mudanca.por ? `${mudanca.por}, ` : ''}${diaEHora(mudanca.em)}`}</span>
        ))}
      {editarNa && vale && situacao === 'ok' && (
        <Link href={telaDeEditarItem(editarNa, id)} prefetch={false} className={SECUNDARIA} aria-label={`Editar item${doBotao}`}>
          Editar item
        </Link>
      )}
      {editarNa && vale && situacao === 'aguardando' && (
        <Link href={telaDeResolver(id)} prefetch={false} className={SECUNDARIA} aria-label={`Resolver item${doBotao}`}>
          Resolver item
        </Link>
      )}
    </li>
  );
}

// `criadoPor` só vem para o admin. `children` é a ação do pedido, depois dos itens.
type DoPedido = Omit<DoItem, 'item'> & { pedido: PedidoDoDia & { criadoPor?: string }; children?: ReactNode };

export function Pedido({ pedido, vale, editarNa, children }: DoPedido) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className={styles.dados}>
        <h2 id={id} className={styles.titulo}>{`Pedido de ${diaEHora(pedido.criadoEm)}${pedido.criadoPor ? `, por ${pedido.criadoPor}` : ''}`}</h2>
        {pedido.status === 'cancelado' && <p className={styles.etiqueta}>Cancelado</p>}
        {pedido.observacao && <p>{`Observação: ${pedido.observacao}`}</p>}
      </div>
      <ul className={styles.itens}>
        {pedido.itens.map((item) => (
          <Item key={item.id} {...{ item, vale, editarNa }} />
        ))}
      </ul>
      {children}
    </section>
  );
}

export function TotalDaNota({ nota: { pedidos, totalCentavos, pendencias } }: { nota: NotaDoDia }) {
  const valendo = pedidos
    .filter((pedido) => pedido.status === 'enviado')
    .flatMap((pedido) => pedido.itens)
    .filter((item) => item.situacao !== 'recusado' && item.quantidade > 0);
  return (
    <div className={styles.total}>
      {textosDoTotal({ totalCentavos, quantosItens: valendo.length, itensSemPreco: pendencias }).map((texto) => (
        <p key={texto}>{texto}</p>
      ))}
      <p className={styles.suave}>Controle interno, sem valor fiscal</p>
    </div>
  );
}

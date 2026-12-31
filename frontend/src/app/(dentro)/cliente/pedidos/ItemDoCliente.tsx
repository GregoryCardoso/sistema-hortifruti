import { reais } from '@/lib/dinheiro';
import { foiRemovido, textoDaMudanca } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import type { ItemDoPedido } from '@/types/api';
import styles from './Pedidos.module.css';

// Uma linha da lista de itens, em Pedido e em Nota. `pelaEquipe`: não foi o cliente que pediu nem escreveu.
export default function ItemDoCliente({ item, cancelado, pelaEquipe }: { item: ItemDoPedido; cancelado: boolean; pelaEquipe: boolean }) {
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

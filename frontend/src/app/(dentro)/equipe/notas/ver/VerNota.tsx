'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import Confirmacao from '@/components/Confirmacao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { useAviso } from '@/lib/memoria';
import { consultaDaNota, NOME_DO_STATUS } from '@/lib/notas';
import { foiRemovido, MUDA_COM_ITEM_RESOLVIDO, numeroDaNota, quantosItens, textoDaMudanca, textoDoMotivo, textosDoTotal } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { NOTAS, PRECOS, telaDeCancelarNota, telaDeEditarItem, telaDeResolver, verNota } from '@/lib/telas';
import { confirmarNota, reabrirNota } from '@/services/api';
import type { ItemDoPedido, NotaDoAdmin, PassoDaNota, PedidoDaNota } from '@/types/api';
import { NotaNaoEncontrada, notaSumiu } from '../NotaNaoEncontrada';
import styles from '../Notas.module.css';

const SECUNDARIA = `${botao.button} ${botao.secundaria}`;

function Item({ item, notaId, podeMudar }: { item: ItemDoPedido; notaId: string; podeMudar: boolean }) {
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
      {situacao === 'aguardando' && podeMudar && <span className={styles.etiqueta}>Aguardando confirmação</span>}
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
        mudancas.map((mudanca, i) => <span key={i} className={styles.suave}>{`${textoDaMudanca(mudanca)} ${mudanca.por}, ${diaEHora(mudanca.em)}`}</span>)}
      {podeMudar && situacao === 'ok' && (
        <Link href={telaDeEditarItem(notaId, id)} prefetch={false} className={SECUNDARIA} aria-label={`Editar item${doBotao}`}>
          Editar item
        </Link>
      )}
      {podeMudar && situacao === 'aguardando' && (
        <Link href={telaDeResolver(id)} prefetch={false} className={SECUNDARIA} aria-label={`Resolver item${doBotao}`}>
          Resolver item
        </Link>
      )}
    </li>
  );
}

function Pedido({ pedido, nota }: { pedido: PedidoDaNota; nota: NotaDoAdmin }) {
  const id = useId();
  const cancelado = pedido.status === 'cancelado';
  return (
    <section aria-labelledby={id}>
      <div className={styles.dados}>
        <h2 id={id} className={styles.titulo}>{`Pedido de ${diaEHora(pedido.criadoEm)}, por ${pedido.criadoPor}`}</h2>
        {cancelado && <p className={styles.etiqueta}>Cancelado</p>}
        {pedido.observacao && <p>{`Observação: ${pedido.observacao}`}</p>}
      </div>
      <ul className={styles.itens}>
        {pedido.itens.map((item) => (
          <Item key={item.id} item={item} notaId={nota.id} podeMudar={!cancelado && nota.status !== 'cancelada'} />
        ))}
      </ul>
    </section>
  );
}

function Confirmar({ nota: { id, numero, marca, totalCentavos } }: { nota: NotaDoAdmin }) {
  const client = useQueryClient();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: NOTAS, muda: MUDA_COM_ITEM_RESOLVIDO });
  const daNota = numeroDaNota(numero);
  // O que estava na tela ao abrir a pergunta. A nota pode ser buscada de novo com ela aberta, e o admin confirmaria um pedido que não viu.
  const [vista, setVista] = useState({ marca, totalCentavos });
  return (
    <Confirmacao
      gatilho="Confirmar nota"
      variante="principal"
      pergunta={`Confirmar a nota ${String(numero).padStart(4, '0')}?`}
      explicacao={`Total ${reais(vista.totalCentavos)}. O cliente não poderá mais mudar o pedido.`}
      acao="Sim, confirmar"
      enviando={enviando}
      erro={erro?.message}
      onAbrir={() => {
        limparErro();
        setVista({ marca, totalCentavos });
      }}
      // Recusada, a nota pode ter mudado. Só ao fechar: antes, a mensagem sumiria junto com a pergunta.
      onFechar={() => erro && void client.invalidateQueries({ queryKey: consultaDaNota(id).queryKey })}
      onConfirmar={() => gravar({ acao: () => confirmarNota(id, vista.marca), aviso: `${daNota} confirmada.`, sujeito: `A ${daNota}`, feito: 'confirmada' })}
    />
  );
}

function Reabrir({ nota: { id, numero }, aoReabrir }: { nota: NotaDoAdmin; aoReabrir: () => void }) {
  const client = useQueryClient();
  const { avisar } = useAviso();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: NOTAS, muda: MUDA_COM_ITEM_RESOLVIDO });
  // Fica na mesma tela, que já mostra a nota aberta.
  function mostrar(nota: NotaDoAdmin) {
    aoReabrir();
    client.setQueryData(consultaDaNota(id).queryKey, nota);
    avisar({ texto: 'Nota reaberta.', tela: verNota(id).split('?')[0] });
  }
  return (
    <Confirmacao
      gatilho="Reabrir nota"
      pergunta={`Reabrir a nota ${String(numero).padStart(4, '0')}?`}
      explicacao="O cliente volta a poder mudar o pedido, se ainda estiver no prazo."
      acao="Sim, reabrir"
      enviando={enviando}
      erro={erro?.message}
      onAbrir={limparErro}
      onFechar={() => erro && void client.invalidateQueries({ queryKey: consultaDaNota(id).queryKey })}
      onConfirmar={() => gravar({ acao: () => reabrirNota(id), mostrar, sujeito: `A ${numeroDaNota(numero)}`, feito: 'reaberta' })}
    />
  );
}

function Acoes({ nota, aoReabrir }: { nota: NotaDoAdmin; aoReabrir: () => void }) {
  const { id, status, pendencias, semItens } = nota;
  if (status === 'entregue' || status === 'cancelada') return null;
  return (
    <div className={styles.secao}>
      {status === 'aberta' && pendencias > 0 && (
        <>
          <p>{`Para confirmar, falta resolver ou pôr preço em ${quantosItens(pendencias)}.`}</p>
          <Link href={PRECOS} prefetch={false} className={SECUNDARIA}>
            Ver preços do dia
          </Link>
        </>
      )}
      {status === 'aberta' && semItens && <p>Nenhum item para entregar. Se for o caso, cancele a nota.</p>}
      {status === 'aberta' && pendencias === 0 && !semItens && <Confirmar nota={nota} />}
      {status === 'confirmada' && <Reabrir nota={nota} aoReabrir={aoReabrir} />}
      <Link href={telaDeCancelarNota(id)} prefetch={false} className={SECUNDARIA}>
        Cancelar nota
      </Link>
    </div>
  );
}

const O_QUE_FOI: Record<PassoDaNota['depois'], string> = { aberta: 'Reaberta', confirmada: 'Confirmada', em_rota: 'Saiu para entrega', entregue: 'Entregue', cancelada: 'Cancelada' };

function textoDoPasso({ antes, depois, pedidoId, motivo, por, em }: PassoDaNota): string {
  const oQue = pedidoId ? 'Pedido cancelado' : antes === null ? 'Criada' : O_QUE_FOI[depois];
  return `${oQue} por ${por} em ${diaEHora(em)}${motivo ? `. ${textoDoMotivo(motivo)}` : ''}`;
}

function TelaDaNota({ nota }: { nota: NotaDoAdmin }) {
  const { numero, cliente, dataEntrega, endereco, status, motivoCancelamento, pedidos, historico, totalCentavos, pendencias } = nota;
  const titulo = useRef<HTMLHeadingElement>(null);
  // Reaberta, o botão tocado some. O foco vai para o título só depois: com a pergunta aberta, o resto da página não o recebe.
  const reabriu = useRef(false);
  useEffect(() => {
    if (reabriu.current) titulo.current?.focus();
    reabriu.current = false;
  }, [status]);
  const id = useId();
  const valendo = pedidos
    .filter((pedido) => pedido.status === 'enviado')
    .flatMap((pedido) => pedido.itens)
    .filter((item) => item.situacao !== 'recusado' && item.quantidade > 0);
  return (
    <div className={styles.tela}>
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
      {pedidos.map((pedido) => (
        <Pedido key={pedido.id} pedido={pedido} nota={nota} />
      ))}
      <div className={styles.total}>
        {textosDoTotal({ totalCentavos, quantosItens: valendo.length, itensSemPreco: pendencias }).map((texto) => (
          <p key={texto}>{texto}</p>
        ))}
        <p className={styles.suave}>Controle interno, sem valor fiscal</p>
      </div>
      {/* A chave libera os botões quando o status muda. */}
      <Acoes key={status} nota={nota} aoReabrir={() => (reabriu.current = true)} />
      <section aria-labelledby={id}>
        <h2 id={id} className={styles.titulo}>
          Histórico
        </h2>
        <ul className={styles.itens}>
          {historico.map((passo, i) => (
            <li key={i} className={styles.item}>
              {textoDoPasso(passo)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Aberta({ id }: { id: string }) {
  const consulta = useQuery(consultaDaNota(id));
  if (notaSumiu(consulta.error)) return <NotaNaoEncontrada />;
  return (
    <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar. A nota pode ter mudado.">
      {(nota) => <TelaDaNota nota={nota} />}
    </Consulta>
  );
}

export default function VerNota() {
  const id = useSearchParams().get('id');
  return id ? <Aberta key={id} id={id} /> : <NotaNaoEncontrada />;
}

'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import Confirmacao from '@/components/Confirmacao';
import Consulta from '@/components/Consulta';
import { diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { useAviso } from '@/lib/memoria';
import { consultaDaNota } from '@/lib/notas';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota, quantosItens, textoDoMotivo } from '@/lib/pedidos';
import { NOTAS, PRECOS, telaDeCancelarNota, telaDeMudarPedido, verNota } from '@/lib/telas';
import { confirmarNota, reabrirNota } from '@/services/api';
import type { NotaDoAdmin, PassoDaNota } from '@/types/api';
import { NotaNaoEncontrada, notaSumiu } from '../NotaNaoEncontrada';
import styles from '../Notas.module.css';
import { CabecalhoDaNota, Pedido, SECUNDARIA, TotalDaNota } from '../PartesDaNota';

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

function textoDoPasso({ antes, depois, pedidoId, motivo, automatico, por, em }: PassoDaNota): string {
  // RN05: a equipe fez um pedido, e a nota confirmada voltou para aberta sozinha.
  if (automatico && depois === 'aberta') return `Reaberta por um pedido novo, de ${por}, em ${diaEHora(em)}`;
  const oQue = pedidoId ? 'Pedido cancelado' : antes === null ? 'Criada' : O_QUE_FOI[depois];
  return `${oQue} por ${por} em ${diaEHora(em)}${motivo ? `. ${textoDoMotivo(motivo)}` : ''}`;
}

function TelaDaNota({ nota }: { nota: NotaDoAdmin }) {
  const { status, pedidos, historico } = nota;
  const titulo = useRef<HTMLHeadingElement>(null);
  // Reaberta, o botão tocado some. O foco vai para o título só depois: com a pergunta aberta, o resto da página não o recebe.
  const reabriu = useRef(false);
  useEffect(() => {
    if (reabriu.current) titulo.current?.focus();
    reabriu.current = false;
  }, [status]);
  const id = useId();
  return (
    <div className={styles.tela}>
      <CabecalhoDaNota nota={nota} titulo={titulo} />
      {pedidos.map((pedido) => {
        const vale = pedido.status === 'enviado' && status !== 'cancelada';
        return (
          <Pedido key={pedido.id} pedido={pedido} vale={vale} editarNa={nota.id}>
            {vale && status === 'aberta' && (
              <Link
                href={telaDeMudarPedido(nota.id, pedido.id)}
                prefetch={false}
                className={`${SECUNDARIA} ${styles.acaoDoPedido}`}
                aria-label={`Mudar pedido de ${diaEHora(pedido.criadoEm)}, por ${pedido.criadoPor}`}
              >
                Mudar pedido
              </Link>
            )}
          </Pedido>
        );
      })}
      <TotalDaNota nota={nota} />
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

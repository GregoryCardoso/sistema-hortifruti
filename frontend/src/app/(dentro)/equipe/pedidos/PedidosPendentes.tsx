'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import { combina } from '@/lib/busca';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { useDataAoEmitir, useFiltrosDosPedidos, useOrigemDaNota, usePedidosPendentes, type FiltrosDosPedidos } from '@/lib/notas';
import { numeroDaNota, quantosItens } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { AGUARDANDO, PEDIDOS_PENDENTES, PEDIR_PARA, PRECOS, telaDeEmitir, telaDeResolver, verNota } from '@/lib/telas';
import type { ClienteComPedidos, EntregaPendente, ItemPendente, PedidoPendente, PedidosPendentes as Pendentes } from '@/types/api';
import { SECUNDARIA } from '../notas/PartesDaNota';
import styles from './Pedidos.module.css';

function Avisos({ avisos: { aguardando, semPreco, atrasados }, verAtrasados }: { avisos: Pendentes['avisos']; verAtrasados: () => void }) {
  if (aguardando + semPreco + atrasados === 0) return null;
  return (
    <ul className={styles.avisos}>
      {aguardando > 0 && (
        <li>
          <Link href={AGUARDANDO} prefetch={false} className={styles.aviso}>
            {`${quantosItens(aguardando)} aguardando`}
            <ChevronRight aria-hidden="true" />
          </Link>
        </li>
      )}
      {semPreco > 0 && (
        <li>
          <Link href={PRECOS} prefetch={false} className={styles.aviso}>
            {`${quantosItens(semPreco)} sem preço`}
            <ChevronRight aria-hidden="true" />
          </Link>
        </li>
      )}
      {atrasados > 0 && (
        <li>
          <button type="button" className={styles.aviso} onClick={verAtrasados}>
            {atrasados === 1 ? '1 entrega atrasada' : `${atrasados} entregas atrasadas`}
            <ChevronRight aria-hidden="true" />
          </button>
        </li>
      )}
    </ul>
  );
}

function Item({ item }: { item: ItemPendente }) {
  const { id, nome, unidade, conteudo, nomeDigitado, observacao, quantidadePedida, quantidade, situacao, soDestaVez } = item;
  return (
    <li className={styles.item}>
      <span>
        <strong>{`${mostrarQuantidade(quantidade)} ${unidade}${conteudo ? ` (${conteudo})` : ''}`}</strong>
        {` ${nome}${quantidade === quantidadePedida ? '' : ` (pediu ${mostrarQuantidade(quantidadePedida)})`}`}
      </span>
      {nomeDigitado && nomeDigitado !== nome && <span>{`Escrito no pedido: ${nomeDigitado}`}</span>}
      {observacao && <span>{`Obs.: ${observacao}`}</span>}
      {soDestaVez && <span className={styles.etiqueta}>Só desta vez</span>}
      {situacao === 'recusado' && <span className={styles.etiqueta}>Não atendido</span>}
      {situacao === 'ok' && quantidade === 0 && <span className={styles.etiqueta}>Removido</span>}
      {situacao === 'aguardando' && (
        <span className={styles.aguardando}>
          <span className={styles.etiqueta}>Aguardando</span>
          <Link href={telaDeResolver(id)} prefetch={false} className={`${SECUNDARIA} ${styles.resolver}`} aria-label={`Resolver item: ${nome}, ${unidade}`}>
            Resolver
          </Link>
        </span>
      )}
    </li>
  );
}

function Pedido({ pedido: { criadoEm, pelaEquipe, observacao, itens } }: { pedido: PedidoPendente }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.pedido}>
      <h4 id={id} className={styles.hora}>{`Pedido de ${diaEHora(criadoEm)}`}</h4>
      {pelaEquipe && <p className={styles.suave}>feito pela equipe</p>}
      <ul className={styles.itens}>
        {itens.map((item) => (
          <Item key={item.id} item={item} />
        ))}
      </ul>
      {observacao && <p>{`Obs.: ${observacao}`}</p>}
    </section>
  );
}

type Dias = Pick<Pendentes, 'hoje' | 'amanha'>;

function textoDoDia(dia: string, { hoje, amanha }: Dias): string {
  const nome = { [hoje]: 'Hoje, ', [amanha]: 'Amanhã, ' }[dia] ?? '';
  return `${nome}${diaDaSemana(dia)}`;
}

// RN16. Quem recusa é a API: aqui é só o caminho. O item aguardando tem o seu botão "Resolver".
function Emitir({ entrega: { notaId, numero, semPreco, pedidos } }: { entrega: EntregaPendente }) {
  const itens = pedidos.flatMap((pedido) => pedido.itens);
  const aguardando = itens.filter((item) => item.situacao === 'aguardando').length;
  if (aguardando + semPreco > 0) {
    const falta = [aguardando > 0 && `${quantosItens(aguardando)} para resolver`, semPreco > 0 && (aguardando > 0 ? `${semPreco} sem preço` : `${quantosItens(semPreco)} sem preço`)];
    return (
      <>
        <p>{`Para emitir, falta: ${falta.filter(Boolean).join(', ')}.`}</p>
        {semPreco > 0 && (
          <Link href={PRECOS} prefetch={false} className={SECUNDARIA}>
            Ver preços do dia
          </Link>
        )}
      </>
    );
  }
  if (!itens.some((item) => item.quantidade > 0)) return <p>Nenhum item para entregar.</p>;
  return (
    <Link href={telaDeEmitir(notaId)} prefetch={false} className={`${botao.button} ${botao.principal}`} aria-label={`Emitir ${numeroDaNota(numero).toLowerCase()}`}>
      Emitir nota
    </Link>
  );
}

// Uma entrega é uma nota. Os pedidos dela continuam separados (RN03).
function Entrega({ entrega, dias }: { entrega: EntregaPendente; dias: Dias }) {
  const { notaId, numero, dataEntrega, endereco, pedidos } = entrega;
  const [, setOrigem] = useOrigemDaNota();
  return (
    <li className={styles.cartao}>
      <div className={styles.dados}>
        <h3 className={styles.dia}>{textoDoDia(dataEntrega, dias)}</h3>
        {dataEntrega < dias.hoje && <p className={styles.etiqueta}>Atrasado</p>}
        <p>{endereco}</p>
      </div>
      {pedidos.map((pedido) => (
        <Pedido key={pedido.id} pedido={pedido} />
      ))}
      <Emitir entrega={entrega} />
      <Link href={verNota(notaId)} prefetch={false} className={SECUNDARIA} onClick={() => setOrigem(PEDIDOS_PENDENTES)}>
        {`Ver ${numeroDaNota(numero).toLowerCase()}`}
      </Link>
    </li>
  );
}

function Cliente({ cliente: { nome, entregas }, dias }: { cliente: ClienteComPedidos; dias: Dias }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {nome}
      </h2>
      <Cartoes>
        {entregas.map((entrega) => (
          <Entrega key={entrega.notaId} entrega={entrega} dias={dias} />
        ))}
      </Cartoes>
    </section>
  );
}

const soAsAtrasadas = (clientes: ClienteComPedidos[], hoje: string) =>
  clientes.map((cliente) => ({ ...cliente, entregas: cliente.entregas.filter(({ dataEntrega }) => dataEntrega < hoje) })).filter(({ entregas }) => entregas.length > 0);

function textoDeVazio({ data, atrasados }: FiltrosDosPedidos, temPedido: boolean): string {
  if (atrasados) return 'Nenhuma entrega atrasada.';
  if (temPedido) return 'Nenhum cliente encontrado com pedido pendente.';
  return data ? 'Nenhum pedido pendente para este dia.' : 'Nenhum pedido pendente. As notas emitidas ficam em Notas.';
}

function Lista({ pendentes: { clientes, ...dias }, filtros }: { pendentes: Pendentes; filtros: FiltrosDosPedidos }) {
  const achados = filtros.atrasados ? soAsAtrasadas(clientes, dias.hoje) : clientes.filter(({ nome }) => combina(filtros.busca, nome));
  if (achados.length === 0) return <p>{textoDeVazio(filtros, clientes.length > 0)}</p>;
  return achados.map((cliente) => <Cliente key={cliente.id} cliente={cliente} dias={dias} />);
}

// O que está em nota aberta, de qualquer data. Sem valores: eles ficam em Notas.
export default function PedidosPendentes() {
  // Os campos usam o estado, que muda na hora. A memória é para quando a pessoa volta.
  const [guardados, guardar] = useFiltrosDosPedidos();
  const [filtros, setFiltros] = useState(guardados);
  const { data, error, refetch, isPlaceholderData } = usePedidosPendentes(filtros.data);
  const [, escolherData] = useDataAoEmitir();
  // Emitir recomeça com a data da nota.
  useEffect(() => {
    escolherData(null);
  }, [escolherData]);
  const campoData = useRef<HTMLInputElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const { atrasados } = filtros;
  // O botão tocado some.
  const trocou = useRef(false);
  useEffect(() => {
    if (trocou.current) (atrasados ? titulo : campoData).current?.focus();
    trocou.current = false;
  }, [atrasados]);

  function mudar(novo: Partial<FiltrosDosPedidos>) {
    const novos = { ...filtros, ...novo };
    setFiltros(novos);
    guardar(novos);
  }
  // Só as atrasadas são de todas as datas e de todos os clientes: a quantidade é a do aviso.
  function verAtrasados(sim: boolean) {
    trocou.current = true;
    mudar({ busca: '', data: '', atrasados: sim });
  }

  return (
    <div className={styles.tela}>
      {atrasados ? (
        <div className={styles.secao}>
          <h2 ref={titulo} tabIndex={-1} className={styles.titulo}>
            {data ? `Entregas atrasadas (${data.avisos.atrasados})` : 'Entregas atrasadas'}
          </h2>
          <Button variant="secundaria" onClick={() => verAtrasados(false)}>
            Ver todos
          </Button>
        </div>
      ) : (
        <>
          {data && <Avisos avisos={data.avisos} verAtrasados={() => verAtrasados(true)} />}
          <div className={styles.secao}>
            <Campo
              rotulo="Buscar cliente"
              type="search"
              name="busca"
              autoComplete="off"
              enterKeyHint="search"
              value={filtros.busca}
              onChange={(event) => mudar({ busca: event.target.value })}
            />
            <Campo
              ref={campoData}
              rotulo="Data da entrega"
              name="data"
              type="date"
              dica={filtros.data ? undefined : 'Mostrando todas as datas.'}
              value={filtros.data}
              onChange={(event) => mudar({ data: event.target.value })}
            />
            {filtros.data && (
              <Button
                variant="secundaria"
                onClick={() => {
                  mudar({ data: '' });
                  // O botão tocado some.
                  campoData.current?.focus();
                }}
              >
                Todas as datas
              </Button>
            )}
          </div>
        </>
      )}
      {/* A lista do filtro anterior não aparece como se fosse a deste. */}
      <Consulta consulta={{ data: isPlaceholderData ? undefined : data, error, refetch }}>{(pendentes) => <Lista pendentes={pendentes} filtros={filtros} />}</Consulta>
      <AcaoDaTela>
        <Link href={PEDIR_PARA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Criar pedido para o cliente
        </Link>
      </AcaoDaTela>
    </div>
  );
}

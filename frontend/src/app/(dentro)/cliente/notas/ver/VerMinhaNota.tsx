'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useId } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import FotoDaEntrega from '@/components/FotoDaEntrega';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { consultaDaMinhaNota, CONTROLE_INTERNO, NOME_DA_MINHA_NOTA, textoDoEstorno, textoDoPagamento } from '@/lib/minhasNotas';
import { numeroDaNota, textoDoMotivo } from '@/lib/pedidos';
import { MINHAS_NOTAS } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';
import type { MinhaNotaAberta, PagamentoDaMinhaNota, PedidoDaMinhaNota } from '@/types/api';
import ItemDoCliente from '../../pedidos/ItemDoCliente';
import styles from '../MinhasNotas.module.css';

const NotaNaoEncontrada = () => <NaoEncontrado texto="Nota não encontrada." caminho={MINHAS_NOTAS} acao="Ver notas" />;

// RN03: cada pedido continua à parte dentro da nota. O cancelado aparece, fora do total.
function UmPedido({ pedido: { criadoEm, pelaEquipe, status, motivoCancelamento, observacao, itens } }: { pedido: PedidoDaMinhaNota }) {
  const id = useId();
  const cancelado = status === 'cancelado';
  return (
    <section aria-labelledby={id}>
      <div className={styles.dados}>
        <h2 id={id} className={styles.titulo}>{`Pedido de ${diaEHora(criadoEm)}`}</h2>
        {pelaEquipe && <p>Feito por nossa equipe</p>}
        {cancelado && <p className={styles.etiqueta}>Cancelado</p>}
        {cancelado && motivoCancelamento && <p>{textoDoMotivo(motivoCancelamento)}</p>}
      </div>
      <ul className={styles.itens}>
        {itens.map((item) => (
          <ItemDoCliente key={item.id} item={item} cancelado={cancelado} pelaEquipe={pelaEquipe} />
        ))}
      </ul>
      {observacao && <p>{`Observação: ${observacao}`}</p>}
    </section>
  );
}

function Pagamentos({ pagamentos }: { pagamentos: PagamentoDaMinhaNota[] }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={styles.titulo}>
        Pagamentos
      </h2>
      {pagamentos.length === 0 ? (
        <p>Nenhum pagamento ainda.</p>
      ) : (
        <ul className={styles.itens}>
          {pagamentos.map((pagamento, i) => (
            <li key={i} className={styles.pagamento}>
              {pagamento.estorno ? <s>{textoDoPagamento(pagamento)}</s> : <span>{textoDoPagamento(pagamento)}</span>}
              {pagamento.estorno && <span>{textoDoEstorno(pagamento.estorno)}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TelaDaNota({ nota }: { nota: MinhaNotaAberta }) {
  const { numero, dataEntrega, endereco, totalCentavos, pagoCentavos, saldoCentavos, situacaoPagamento, pedidos, pagamentos } = nota;
  const valores: [string, number][] = [['Total', totalCentavos], ['Pago', pagoCentavos]];
  if (saldoCentavos > 0) valores.push(['Falta', saldoCentavos]);
  return (
    <div className={styles.tela}>
      <div className={styles.dados}>
        <p className={styles.etiqueta}>{NOME_DA_MINHA_NOTA[situacaoPagamento]}</p>
        <h2 className={styles.titulo}>{numeroDaNota(numero)}</h2>
        <p>{`Entrega ${diaDaSemana(dataEntrega)}`}</p>
        <p>{endereco}</p>
      </div>
      <dl className={styles.valores}>
        {valores.map(([nome, centavos]) => (
          <div key={nome}>
            <dt>{nome}</dt>
            <dd>{reais(centavos)}</dd>
          </div>
        ))}
      </dl>
      {pedidos.map((pedido) => (
        <UmPedido key={pedido.id} pedido={pedido} />
      ))}
      <Pagamentos pagamentos={pagamentos} />
      {/* No fim: a foto é a única coisa que chega depois. */}
      <FotoDaEntrega entrega={nota} />
      <p className={styles.suave}>{CONTROLE_INTERNO}</p>
    </div>
  );
}

function Aberta({ id }: { id: string }) {
  const consulta = useQuery(consultaDaMinhaNota(id));
  if (consulta.error instanceof ApiRequestError && consulta.error.code === 'NOTA_NAO_ENCONTRADA') return <NotaNaoEncontrada />;
  return (
    <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar. A nota pode ter mudado.">
      {(nota) => <TelaDaNota nota={nota} />}
    </Consulta>
  );
}

export default function VerMinhaNota() {
  const id = useSearchParams().get('id');
  return id ? <Aberta key={id} id={id} /> : <NotaNaoEncontrada />;
}

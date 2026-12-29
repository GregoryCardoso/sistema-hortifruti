'use client';

import Link from 'next/link';
import { useId } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { diaDaSemana } from '@/lib/datas';
import { usePainel } from '@/lib/notas';
import { useItensAguardando } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { useQuemEntrou } from '@/lib/sessao';
import { PEDIR_PARA, PRECOS, telaDaNotaDoDia, telaDeResolver, verNota } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';
import type { NotaDaLista, Papel } from '@/types/api';
import DataDoDia, { useDataDoDia } from '../DataDoDia';
import CartaoDaNota from '../notas/CartaoDaNota';
import { SECUNDARIA } from '../notas/PartesDaNota';
import styles from './Hoje.module.css';

const comQuantos = (titulo: string, quantos: number) => (quantos > 0 ? `${titulo} (${quantos})` : titulo);

function ItensAguardando() {
  const consulta = useItensAguardando();
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {comQuantos('Itens aguardando', consulta.data?.length ?? 0)}
      </h2>
      <p>De todas as datas.</p>
      <Consulta consulta={consulta}>
        {(itens) =>
          itens.length === 0 ? (
            <p>Nenhum item aguardando.</p>
          ) : (
            <Cartoes>
              {itens.map(({ id: itemId, nome, quantidade, unidade, cliente, dataEntrega, observacao }) => (
                <Cartao
                  key={itemId}
                  href={telaDeResolver(itemId)}
                  titulo={`${nome}, ${mostrarQuantidade(quantidade)} ${unidade}`}
                  detalhes={[cliente, `Entrega ${diaDaSemana(dataEntrega)}`, observacao && `Observação: ${observacao}`]}
                />
              ))}
            </Cartoes>
          )
        }
      </Consulta>
    </section>
  );
}

function ItensSemPreco({ quantos }: { quantos: number }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {comQuantos('Itens sem preço', quantos)}
      </h2>
      <p>De todas as datas.</p>
      {quantos === 0 ? (
        <p>Nenhum item sem preço.</p>
      ) : (
        <Link href={PRECOS} prefetch={false} className={SECUNDARIA}>
          Ver preços do dia
        </Link>
      )}
    </section>
  );
}

function Notas({ titulo, notas, papel }: { titulo: string; notas: NotaDaLista[]; papel: Papel }) {
  const id = useId();
  // Só o admin tem a nota com as ações.
  const abrir = papel === 'admin' ? verNota : telaDaNotaDoDia;
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {comQuantos(titulo, notas.length)}
      </h2>
      {notas.length === 0 ? (
        <p>Nenhuma nota para este dia.</p>
      ) : (
        <Cartoes>
          {notas.map((nota) => (
            <CartaoDaNota key={nota.id} nota={nota} href={abrir(nota.id)} />
          ))}
        </Cartoes>
      )}
    </section>
  );
}

function PainelDoDia({ papel }: { papel: Papel }) {
  const [data, setData] = useDataDoDia('data-de-hoje');
  const consulta = usePainel(data);
  // A escolhida ficou para trás, com a tela aberta por dias.
  if (data !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') setData('');

  return (
    <div className={styles.tela}>
      <DataDoDia papel={papel} data={data} dias={consulta.data} onMudar={setData} />
      {papel === 'admin' && <ItensAguardando />}
      <Consulta consulta={consulta} textoAtualizando="Procurando...">
        {({ data: doDia, notas, atrasadas, itensSemPreco }) => (
          <>
            {itensSemPreco !== undefined && <ItensSemPreco quantos={itensSemPreco} />}
            {atrasadas.length > 0 && <Notas titulo="Atrasadas" notas={atrasadas} papel={papel} />}
            <Notas titulo={`Notas de ${diaDaSemana(doDia)}`} notas={notas} papel={papel} />
          </>
        )}
      </Consulta>
      <AcaoDaTela>
        <Link href={PEDIR_PARA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Criar pedido para o cliente
        </Link>
      </AcaoDaTela>
    </div>
  );
}

export default function Hoje() {
  const { usuario } = useQuemEntrou();
  return usuario ? <PainelDoDia papel={usuario.papel} /> : null;
}

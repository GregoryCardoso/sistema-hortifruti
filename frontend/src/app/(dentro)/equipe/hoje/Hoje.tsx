'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { diaDaSemana } from '@/lib/datas';
import { useMemoria } from '@/lib/memoria';
import { usePainel } from '@/lib/notas';
import { useItensAguardando } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { useQuemEntrou } from '@/lib/sessao';
import { PEDIR_PARA, PRECOS, telaDaNotaDoDia, telaDeResolver, verNota } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';
import type { NotaDaLista, Painel, Papel } from '@/types/api';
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

// `data` vazia é hoje. As datas vêm do servidor: o relógio do celular pode estar errado.
type DaData = { data: string; painel?: Painel; onMudar: (data: string) => void };

function DataDoAdmin({ data, painel, onMudar }: DaData) {
  const campo = useRef<HTMLInputElement>(null);
  const hoje = painel?.hoje ?? '';
  return (
    <div className={styles.secao}>
      {/* A data de hoje vira vazia: deixado aberto, o painel passa sozinho para o dia seguinte. */}
      <Campo ref={campo} rotulo="Data da entrega" name="data" type="date" value={data || hoje} onChange={(event) => onMudar(event.target.value === hoje ? '' : event.target.value)} />
      {data !== '' && data !== hoje && (
        <Button
          variant="secundaria"
          onClick={() => {
            onMudar('');
            // O botão tocado some.
            campo.current?.focus();
          }}
        >
          Voltar para hoje
        </Button>
      )}
    </div>
  );
}

function DataDoFuncionario({ data, painel, onMudar }: DaData) {
  // Sem resposta ainda, os dias ficam sem a data. A escolha guardada só pode ser a de amanhã.
  const amanha = painel?.amanha ?? data;
  return (
    <Selecao rotulo="Data da entrega" name="data" value={data === painel?.hoje ? '' : data} onChange={(event) => onMudar(event.target.value)}>
      <option value="">{painel ? `Hoje, ${diaDaSemana(painel.hoje)}` : 'Hoje'}</option>
      {amanha && <option value={amanha}>{painel ? `Amanhã, ${diaDaSemana(painel.amanha)}` : 'Amanhã'}</option>}
    </Selecao>
  );
}

function PainelDoDia({ papel }: { papel: Papel }) {
  // O campo usa o estado, que muda na hora. A memória é para quando a pessoa volta.
  const [guardada, guardar] = useMemoria('data-de-hoje', '');
  const [data, setData] = useState(guardada);
  const consulta = usePainel(data);
  const DaData = papel === 'admin' ? DataDoAdmin : DataDoFuncionario;

  useEffect(() => {
    guardar(data);
  }, [data, guardar]);
  // A escolhida ficou para trás, com a tela aberta por dias.
  if (data !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') setData('');

  return (
    <div className={styles.tela}>
      <DaData data={data} painel={consulta.data} onMudar={setData} />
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

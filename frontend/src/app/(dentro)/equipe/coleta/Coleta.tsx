'use client';

import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { coletaDoAparelho, DIA_DA_COLETA, nomeDoProduto, resumoDaLinha, useColeta } from '@/lib/coleta';
import { diaDaSemana, diaEHora, hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import { useQuemEntrou } from '@/lib/sessao';
import { telaDeLancar } from '@/lib/telas';
import { ApiRequestError, semResposta } from '@/services/api';
import type { Coleta as ListaDeColeta, LinhaDaColeta, Usuario } from '@/types/api';
import DataDoDia, { DataAteHoje, useDataDoDia } from '../DataDoDia';
import styles from './Coleta.module.css';
import Lancados from './Lancados';

type PropsDaLista = { lista: ListaDeColeta; usuario: Usuario; travada: boolean };

function Lista({ lista: { data, linhas }, usuario, travada }: PropsDaLista) {
  const id = useId();
  const valem = linhas.filter(({ coletado }) => coletado > 0);
  const anuladas = linhas.filter(({ coletado }) => coletado === 0);
  const cartoes = (quais: LinhaDaColeta[]) => (
    <Cartoes>
      {quais.map((linha) =>
        linha.unidadeId === null ? (
          // Marcação antiga de item avulso: não abre Lançar, e é aqui que se anula.
          <li key={linha.id} className={styles.antiga}>
            <h3 className={styles.nome}>{nomeDoProduto(linha)}</h3>
            <Lancados lancamentos={linha.lancamentos} dia={data} usuario={usuario} travada={travada} />
          </li>
        ) : (
          <Cartao
            key={linha.id}
            href={travada ? undefined : telaDeLancar({ lancamento: linha.lancamentos[0].id, dia: data })}
            titulo={nomeDoProduto(linha)}
            destaque={linha.coletado > 0 ? resumoDaLinha(linha) : undefined}
            desativado={linha.coletado === 0}
          />
        )
      )}
    </Cartoes>
  );
  return (
    <>
      <section aria-labelledby={`${id}-dia`} className={styles.secao}>
        <h2 id={`${id}-dia`} className={styles.titulo}>
          {`Coleta de ${diaDaSemana(data)}`}
        </h2>
        {travada && <p>Para lançar, é preciso internet.</p>}
        {valem.length === 0 ? <p>Nada lançado neste dia.</p> : cartoes(valem)}
      </section>
      {anuladas.length > 0 && (
        <section aria-labelledby={`${id}-anulados`} className={styles.secao}>
          <h2 id={`${id}-anulados`} className={styles.titulo}>
            {`Anulados (${anuladas.length})`}
          </h2>
          {cartoes(anuladas)}
        </section>
      )}
    </>
  );
}

// Sem o servidor, o que a pessoa não veria com ele também não aparece: sem escolher o dia, só vale o de hoje.
function primeiroDiaVisto(data: string, { papel }: Usuario): string {
  if (data === '') return hojeEmSaoPaulo();
  return papel === 'funcionario' ? somarDias(hojeEmSaoPaulo(), -1) : '';
}

type PropsDoDia = { usuario: Usuario; data: string; consulta: ReturnType<typeof useColeta> };

// A lista de uma data. Sem resposta do servidor, mostra a última vista, só para ver.
function ColetaDoDia({ usuario, data, consulta }: PropsDoDia) {
  const { error, isFetching, isPlaceholderData, dataUpdatedAt, refetch } = consulta;
  // A consulta perde o erro ao ser refeita. Guardado até a resposta, a lista do aparelho não pisca nem destrava.
  const [ultimo, setUltimo] = useState<Error | null>(null);
  if (!isFetching && ultimo !== error) setUltimo(error);
  const falha = error ?? (isFetching ? ultimo : null);
  const semRede = falha !== null && semResposta(falha);

  const doAparelho = useMemo(() => (semRede ? coletaDoAparelho(usuario.id) : null), [semRede, usuario.id]);
  const serve = doAparelho !== null && (data === '' || doAparelho.valor.data === data);
  let vista = serve ? doAparelho : null;
  // A da memória é desta data. A de outra data fica só até a resposta, e não aparece aqui.
  if (consulta.data && !isPlaceholderData) vista = { valor: consulta.data, em: dataUpdatedAt };
  if (semRede && vista && vista.valor.data < primeiroDiaVisto(data, usuario)) vista = null;

  return (
    <Consulta
      consulta={{ data: vista?.valor, error: falha, refetch }}
      textoAntiga={semRede && vista ? `Sem internet. Lista vista em ${diaEHora(new Date(vista.em).toISOString())}. Pode ter mudado.` : undefined}
    >
      {(lista) => <Lista lista={lista} usuario={usuario} travada={semRede} />}
    </Consulta>
  );
}

function Tela({ usuario }: { usuario: Usuario }) {
  const [data, setData] = useDataDoDia(DIA_DA_COLETA);
  const consulta = useColeta(usuario.id, data);
  // A escolhida ficou para trás, com a tela aberta por dias.
  if (data !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') setData('');
  const campo = { rotulo: 'Dia da coleta', data, hoje: consulta.data?.hoje, onMudar: setData };
  return (
    <div className={styles.tela}>
      {usuario.papel === 'admin' ? <DataAteHoje {...campo} /> : <DataDoDia {...campo} outro={{ nome: 'Ontem', dia: consulta.data?.ontem }} />}
      <ColetaDoDia key={data} usuario={usuario} data={data} consulta={consulta} />
      <AcaoDaTela>
        <Link href={telaDeLancar()} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Lançar coleta
        </Link>
      </AcaoDaTela>
    </div>
  );
}

export default function Coleta() {
  const { usuario } = useQuemEntrou();
  return usuario ? <Tela key={usuario.id} usuario={usuario} /> : null;
}

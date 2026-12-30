'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { COLETA, DIA_DA_COLETA, esperandoFora, nomeDoProduto, resumoDaLinha, useColeta, useOpcoesDaColeta } from '@/lib/coleta';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { useFila, type Envio } from '@/lib/fila';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import { mostrarQuantidade } from '@/lib/quantidade';
import { useQuemEntrou } from '@/lib/sessao';
import { PRECOS_DA_COMPRA, telaDeLancar } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import { ApiRequestError } from '@/services/api';
import type { ABuscar as LinhaABuscar, Coleta as ListaDeColeta, LinhaDaColeta, Usuario } from '@/types/api';
import DataDoDia, { DataAteHoje, useDataDoDia } from '../DataDoDia';
import styles from './Coleta.module.css';
import Lancados from './Lancados';
import { useVistaDaColeta } from './useVistaDaColeta';

type PropsDaLista = { lista: ListaDeColeta; usuario: Usuario; semRede: boolean };

function Lista({ lista: { data, linhas }, usuario, semRede }: PropsDaLista) {
  const id = useId();
  const valem = linhas.filter(({ coletado }) => coletado > 0);
  const anuladas = linhas.filter(({ coletado }) => coletado === 0);
  const toque = useToqueNaLinhaCerta();
  const cartoes = (quais: LinhaDaColeta[]) => (
    <Cartoes>
      {quais.map((linha) =>
        linha.unidadeId === null ? (
          // Marcação antiga de item avulso: não abre Lançar, e é aqui que se anula.
          <li key={linha.id} className={styles.antiga}>
            <h3 className={styles.nome}>{nomeDoProduto(linha)}</h3>
            <Lancados lancamentos={linha.lancamentos} dia={data} usuario={usuario} travada={semRede} />
          </li>
        ) : (
          <Cartao
            key={linha.id}
            href={telaDeLancar({ lancamento: linha.lancamentos[0].id, dia: data })}
            titulo={nomeDoProduto(linha)}
            destaque={linha.coletado > 0 ? resumoDaLinha(linha) : undefined}
            desativado={linha.coletado === 0}
          />
        )
      )}
    </Cartoes>
  );
  return (
    <div {...toque}>
      <section aria-labelledby={`${id}-dia`} className={styles.secao}>
        <h2 id={`${id}-dia`} className={styles.titulo}>
          {`Coleta de ${diaDaSemana(data)}`}
        </h2>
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
    </div>
  );
}

const situacaoDe = ({ situacao, desfeito }: Envio) => {
  if (situacao === 'enviado') return 'Já chegou. Falta atualizar a lista.';
  return desfeito ? 'Desfeito. Vai entrar como anulado.' : null;
};

// O que o dono encomendou e ainda não chegou, um cartão por fornecedor. Só para ver: quem busca lança o que pegou de verdade.
function ABuscar({ linhas }: { linhas: LinhaABuscar[] }) {
  const id = useId();
  if (linhas.length === 0) return null;
  const fornecedores = [...new Set(linhas.map(({ fornecedor }) => fornecedor))];
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        A buscar
      </h2>
      <ul className={styles.produtos}>
        {fornecedores.map((fornecedor) => (
          <li key={fornecedor} className={styles.fornecedor}>
            <h3 className={styles.nome}>{fornecedor}</h3>
            <ul className={styles.lancados}>
              {linhas.map((linha, i) => linha.fornecedor === fornecedor && <li key={i}>{`${mostrarQuantidade(linha.falta)} ${linha.unidade} de ${linha.nome}`}</li>)}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

// O que ainda não está na lista, de qualquer dia. Fica fora da soma: o número é sempre o do servidor.
function Aguardando({ envios }: { envios: Envio[] }) {
  const id = useId();
  if (envios.length === 0) return null;
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {`Aguardando envio (${envios.length})`}
      </h2>
      <p>Entram na soma e saem de A buscar quando chegarem.</p>
      <Cartoes>
        {envios.map((envio) => (
          <Cartao key={envio.id} titulo={envio.texto} detalhes={[diaEHora(new Date(envio.em).toISOString()), situacaoDe(envio)]} />
        ))}
      </Cartoes>
    </section>
  );
}

// Nada aqui se toca. Vem depois da lista, e o lugar continua quando algo some, enquanto estiver à vista: uma encomenda nova ou um item
// que chega ao servidor não pode mover as linhas debaixo do dedo.
function DepoisDaLista({ aBuscar, envios }: { aBuscar: LinhaABuscar[]; envios: Envio[] }) {
  const [houve, setHouve] = useState(false);
  if (aBuscar.length + envios.length > 0 && !houve) setHouve(true);
  if (!houve) return null;
  return (
    <div ref={guardarLugarNoFim}>
      <div className={styles.tela}>
        <ABuscar linhas={aBuscar} />
        <Aguardando envios={envios} />
      </div>
    </div>
  );
}

// O que outra aba enviou sai da fila antes de esta buscar a lista de novo. Até a busca, continua como "já chegou": não pode sumir dos dois lugares.
function useFilaSemSumir(usuarioId: string, fila: Envio[] | undefined, { data, dataUpdatedAt }: ReturnType<typeof useColeta>): Envio[] {
  const client = useQueryClient();
  const [visto, setVisto] = useState<{ fila?: Envio[]; foram: Envio[]; em: number }>({ foram: [], em: 0 });
  if (fila && fila !== visto.fila) {
    const sairam = (visto.fila ?? []).filter(({ id, situacao }) => situacao !== 'recusado' && !fila.some((envio) => envio.id === id));
    const continuam = visto.em === dataUpdatedAt ? visto.foram : [];
    setVisto({ fila, foram: [...continuam, ...sairam.map((envio) => ({ ...envio, situacao: 'enviado' as const }))], em: dataUpdatedAt });
  }
  const foram = visto.em === dataUpdatedAt ? visto.foram : [];
  // Na aba que enviou, a lista já veio.
  const falta = esperandoFora(foram, data).length;
  useEffect(() => {
    if (falta > 0) void client.invalidateQueries({ queryKey: [...COLETA, usuarioId] });
  }, [client, usuarioId, falta]);
  return [...(fila ?? []), ...foram].sort((a, b) => a.ordem! - b.ordem!);
}

type PropsDoDia = { usuario: Usuario; data: string; consulta: ReturnType<typeof useColeta>; fila: Envio[] | undefined };

// A lista de uma data. Sem resposta do servidor, mostra a última vista.
function ColetaDoDia({ usuario, data, consulta, fila }: PropsDoDia) {
  const { lista: vista, em, falha, semRede } = useVistaDaColeta(usuario, data, consulta);
  const esperando = useFilaSemSumir(usuario.id, fila, consulta);
  return (
    <>
      <div>
        <Consulta
          consulta={{ data: vista, error: falha, refetch: consulta.refetch }}
          textoAntiga={semRede && em !== undefined ? `Sem internet. Lista vista em ${diaEHora(new Date(em).toISOString())}. Pode ter mudado.` : undefined}
        >
          {(lista) => <Lista lista={lista} usuario={usuario} semRede={semRede} />}
        </Consulta>
      </div>
      <DepoisDaLista aBuscar={vista?.aBuscar ?? []} envios={esperandoFora(esperando, vista)} />
    </>
  );
}

function Tela({ usuario }: { usuario: Usuario }) {
  const [data, setData] = useDataDoDia(DIA_DA_COLETA);
  const consulta = useColeta(usuario.id, data);
  // Só para ficarem no aparelho: basta abrir Coleta uma vez com internet para depois lançar sem ela.
  useOpcoesDaColeta(usuario.id);
  const fila = useFila(usuario.id);
  // A escolhida ficou para trás, com a tela aberta por dias.
  if (data !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') setData('');
  const campo = { rotulo: 'Dia da coleta', data, hoje: consulta.data?.hoje, onMudar: setData };
  return (
    <div className={styles.tela}>
      {usuario.papel === 'admin' ? <DataAteHoje {...campo} /> : <DataDoDia {...campo} outro={{ nome: 'Ontem', dia: consulta.data?.ontem }} />}
      {/* Sempre aqui e sem contagem: um número que chegasse depois mudaria o tamanho dele. */}
      {usuario.papel === 'admin' && (
        <Link href={PRECOS_DA_COMPRA} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
          Preços da compra
        </Link>
      )}
      <ColetaDoDia key={data} usuario={usuario} data={data} consulta={consulta} fila={fila} />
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

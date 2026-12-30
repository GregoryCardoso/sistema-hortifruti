'use client';

import { useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import { COLETA, coletaDoAparelho, useColeta } from '@/lib/coleta';
import { diaDaSemana, diaEHora, hojeEmSaoPaulo } from '@/lib/datas';
import { useFalhas } from '@/lib/memoria';
import { mostrarQuantidade } from '@/lib/quantidade';
import { conferirSessao, useQuemEntrou } from '@/lib/sessao';
import { ApiRequestError, marcarColeta, semResposta } from '@/services/api';
import type { Coleta as ListaDeColeta, LinhaDaColeta, Papel, Usuario } from '@/types/api';
import DataDoDia, { useDataDoDia } from '../DataDoDia';
import styles from './Coleta.module.css';

function textoDoEstado({ total, coletado, falta }: LinhaDaColeta): string | null {
  const pego = mostrarQuantidade(coletado);
  if (coletado === 0) return null;
  if (total === 0) return `Coletado: ${pego}. Nenhum pedido precisa mais.`;
  if (falta === 0) return 'Coletado';
  return falta > 0 ? `Já coletado: ${pego}. Falta: ${mostrarQuantidade(falta)}.` : `Coletado: ${pego}. Sobra: ${mostrarQuantidade(-falta)}.`;
}

const estaMarcada = ({ coletado, falta }: LinhaDaColeta) => coletado > 0 && falta <= 0;

function textoDoErro(err: unknown, marcando: boolean): string {
  if (!(err instanceof ApiRequestError)) return 'Algo deu errado. Tente de novo.';
  return semResposta(err) ? `Sem resposta do sistema. Este item pode ter sido ${marcando ? 'marcado' : 'desmarcado'}.` : err.message;
}

type PropsDaLinha = {
  linha: LinhaDaColeta;
  data: string;
  // Sem internet, só dá para ver.
  travada: boolean;
  // Quando chegou a última resposta da lista, certa ou com erro.
  respostaEm: number;
  // A linha saiu da lista com o foco nela.
  aoSumir: () => void;
};

function Linha({ linha, data, travada, respostaEm, aoSumir }: PropsDaLinha) {
  const { tipo, nome, unidade, conteudo, cliente, observacao, total } = linha;
  const client = useQueryClient();
  const { avisarFalha } = useFalhas();
  const id = useId();
  const caixa = useRef<HTMLInputElement>(null);
  const aberta = useRef(false);
  const enviando = useRef(false);
  // O que a pessoa tocou, e quando foi gravado. Vale até chegar uma lista de depois disso: antes, ela ainda mostraria como era.
  const [tocada, setTocada] = useState<{ marcar: boolean; gravadaEm: number | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregando = tocada !== null && (tocada.gravadaEm === null || respostaEm < tocada.gravadaEm);
  const estado = textoDoEstado(linha);
  const emBaixo = conteudo ? `${unidade} (${conteudo})` : unidade;

  useEffect(() => {
    aberta.current = true;
    return () => {
      aberta.current = false;
    };
  }, []);
  // `useLayoutEffect`: a limpeza roda antes de a caixa sair da página, quando ainda se sabe que o foco estava nela.
  const sumir = useRef(aoSumir);
  useLayoutEffect(() => {
    sumir.current = aoSumir;
  }, [aoSumir]);
  useLayoutEffect(() => {
    const el = caixa.current;
    return () => {
      if (el && document.activeElement === el) sumir.current();
    };
  }, []);

  async function tocar() {
    if (travada || carregando || enviando.current) return;
    const marcar = !estaMarcada(linha);
    enviando.current = true;
    setErro(null);
    setTocada({ marcar, gravadaEm: null });
    try {
      await marcarColeta(linha, data, marcar ? total : 0);
      setTocada({ marcar, gravadaEm: Date.now() });
    } catch (err) {
      conferirSessao(client, err);
      const texto = textoDoErro(err, marcar);
      setTocada(null);
      setErro(texto);
      if (!aberta.current) avisarFalha(`${nome}, ${unidade}: ${texto}`);
    }
    enviando.current = false;
    // Também com erro: outra pessoa pode ter mudado, ou só a resposta se perdeu.
    void client.invalidateQueries({ queryKey: COLETA });
  }

  return (
    <li>
      <label className={styles.linha}>
        <input
          ref={caixa}
          type="checkbox"
          checked={carregando ? tocada.marcar : estaMarcada(linha)}
          onChange={() => void tocar()}
          aria-disabled={travada || carregando || undefined}
          aria-busy={carregando || undefined}
          aria-describedby={erro ? id : undefined}
        />
        <span className={styles.textos}>
          <span className={styles.nome}>{nome}</span>{' '}
          <span className={styles.quanto}>
            <span>{total === 0 ? emBaixo : `${mostrarQuantidade(total)} ${emBaixo}`}</span>{' '}
            {estado && <span className={styles.estado}>{estado}</span>}
          </span>{' '}
          {tipo === 'item' && <span className={styles.detalhe}>{cliente}</span>}{' '}
          {observacao && <span className={styles.detalhe}>{`Observação: ${observacao}`}</span>}
        </span>
        {carregando && <LoaderCircle className={styles.girando} aria-hidden="true" />}
      </label>
      {erro && (
        <p id={id} role="alert" className={styles.erro}>
          {erro}
        </p>
      )}
    </li>
  );
}

const avisoDeAguardando = (n: number) =>
  `${n === 1 ? '1 item aguardando ficou' : `${n} itens aguardando ficaram`} fora da soma. Veja no fim da lista.`;
// Onde cada um acha as atrasadas.
const avisoDeAtrasadas = (n: number, papel: Papel) =>
  `${n === 1 ? '1 nota atrasada ainda não saiu e não entra' : `${n} notas atrasadas ainda não saíram e não entram`} nesta soma. Veja em ${papel === 'admin' ? 'Notas' : 'Hoje'}.`;

type PropsDaLista = Pick<PropsDaLinha, 'travada' | 'respostaEm'> & { lista: ListaDeColeta; papel: Papel };

function Lista({ lista: { data, linhas, aguardando, atrasadas }, papel, ...estado }: PropsDaLista) {
  const id = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const precisa = linhas.filter(({ total }) => total > 0);
  const sobras = linhas.filter(({ total }) => total === 0);
  const cartoes = (quais: LinhaDaColeta[]) => (
    <Cartoes>
      {quais.map((linha) => (
        <Linha key={linha.id} linha={linha} data={data} {...estado} aoSumir={() => titulo.current?.focus({ preventScroll: true })} />
      ))}
    </Cartoes>
  );
  return (
    <>
      {aguardando.length > 0 && <p className={styles.aviso}>{avisoDeAguardando(aguardando.length)}</p>}
      {atrasadas > 0 && <p className={styles.aviso}>{avisoDeAtrasadas(atrasadas, papel)}</p>}
      <section aria-labelledby={`${id}-dia`} className={styles.secao}>
        <h2 ref={titulo} id={`${id}-dia`} tabIndex={-1} className={styles.titulo}>
          {`Coleta de ${diaDaSemana(data)}`}
        </h2>
        {estado.travada && linhas.length > 0 && <p>Para marcar, é preciso internet.</p>}
        {precisa.length === 0 ? (
          <p>Nada para coletar neste dia.</p>
        ) : (
          <>
            <p className={styles.contagem}>{`Coletados: ${precisa.filter(estaMarcada).length} de ${precisa.length}`}</p>
            {cartoes(precisa)}
          </>
        )}
      </section>
      {sobras.length > 0 && (
        <section aria-labelledby={`${id}-sobras`} className={styles.secao}>
          <h2 id={`${id}-sobras`} className={styles.titulo}>
            {`Não precisa mais (${sobras.length})`}
          </h2>
          {cartoes(sobras)}
        </section>
      )}
      {aguardando.length > 0 && (
        <section aria-labelledby={`${id}-aguardando`} className={styles.secao}>
          <h2 id={`${id}-aguardando`} className={styles.titulo}>
            {`Itens aguardando (${aguardando.length})`}
          </h2>
          {papel === 'admin' && <p>Resolva em Pedidos.</p>}
          <Cartoes>
            {aguardando.map(({ id: itemId, nome, unidade, quantidade, cliente, observacao }) => (
              <Cartao key={itemId} titulo={`${nome}, ${mostrarQuantidade(quantidade)} ${unidade}`} detalhes={[cliente, observacao && `Observação: ${observacao}`]} />
            ))}
          </Cartoes>
        </section>
      )}
    </>
  );
}

type PropsDoDia = { usuario: Usuario; data: string; consulta: ReturnType<typeof useColeta> };

// A lista de uma data. Sem resposta do servidor, mostra a última vista, só para ver.
function ColetaDoDia({ usuario, data, consulta }: PropsDoDia) {
  const { error, isFetching, isPlaceholderData, dataUpdatedAt, errorUpdatedAt, refetch } = consulta;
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
  // Sem o servidor, o dia que já passou não aparece: o funcionário não o vê.
  if (semRede && vista && vista.valor.data < hojeEmSaoPaulo()) vista = null;

  return (
    <Consulta
      consulta={{ data: vista?.valor, error: falha, refetch }}
      textoAntiga={semRede && vista ? `Sem internet. Lista vista em ${diaEHora(new Date(vista.em).toISOString())}. Pode ter mudado.` : undefined}
    >
      {(lista) => <Lista lista={lista} papel={usuario.papel} travada={semRede} respostaEm={Math.max(dataUpdatedAt, errorUpdatedAt)} />}
    </Consulta>
  );
}

function Tela({ usuario }: { usuario: Usuario }) {
  const [data, setData] = useDataDoDia('data-da-coleta');
  const consulta = useColeta(usuario.id, data);
  // A escolhida ficou para trás, com a tela aberta por dias.
  if (data !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') setData('');
  return (
    <div className={styles.tela}>
      <DataDoDia papel={usuario.papel} data={data} dias={consulta.data} onMudar={setData} />
      <ColetaDoDia key={data} usuario={usuario} data={data} consulta={consulta} />
    </div>
  );
}

export default function Coleta() {
  const { usuario } = useQuemEntrou();
  return usuario ? <Tela key={usuario.id} usuario={usuario} /> : null;
}

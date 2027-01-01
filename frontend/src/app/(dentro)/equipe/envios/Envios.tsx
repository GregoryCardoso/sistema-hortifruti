'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import AvisoReservado from '@/components/AvisoReservado';
import Confirmacao from '@/components/Confirmacao';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import { diaEHora } from '@/lib/datas';
import { desfazer, tentarDeNovo, tirar, useAndamentoDaFila, useFila, type Envio, type TipoDeEnvio } from '@/lib/fila';
import { useQuemEntrou, useSessao } from '@/lib/sessao';
import { TIPOS_DE_ENVIO, useMandarFila } from '@/lib/tiposDeEnvio';
import { ApiRequestError, semResposta, sessaoPerdida } from '@/services/api';
import type { Papel, Usuario } from '@/types/api';
import styles from './Envios.module.css';

const AGUARDANDO = 'Aguardando envio';
const RECUSADOS = 'Não foram aceitos';
const secaoDe = ({ situacao }: Envio) => (situacao === 'recusado' ? RECUSADOS : AGUARDANDO);
const NAO_ENTROU = 'Você desfez este lançamento, e ele não foi gravado. Pode tirar da lista.';
const SEM_CONEXAO = 'Sem conexão. Está tudo guardado neste aparelho.';
const FORA_DO_AR = 'O sistema está fora do ar. Está tudo guardado neste aparelho.';
const NAO_DEU = 'Algo deu errado. Tente de novo.';

// Guardado por uma versão mais nova do app, o tipo pode não existir aqui: só mostra o texto.
const tipoDe = ({ tipo }: Envio): TipoDeEnvio | undefined => (Object.hasOwn(TIPOS_DE_ENVIO, tipo) ? TIPOS_DE_ENVIO[tipo] : undefined);
function explicacaoDeTirar(envio: Envio): string {
  const { gravado, desfeito } = envio;
  if (gravado) return 'Ele está gravado e ainda conta. Só sai desta lista.';
  return desfeito ? NAO_ENTROU : (tipoDe(envio)?.aoTirar ?? 'O sistema não aceitou.');
}

// Sem sessão ou com a conta trocada, a moldura já está encaminhando.
function avisoDe(falha: Error | null): string | null {
  if (!falha || sessaoPerdida(falha) || (falha instanceof ApiRequestError && falha.code === 'OUTRA_PESSOA')) return null;
  return semResposta(falha) ? SEM_CONEXAO : FORA_DO_AR;
}

type PropsDoCartao = { envio: Envio; pessoaId: string; papel: Papel; enviando: boolean; aoAbrir: (envio: Envio | null) => void; mandar: () => Promise<void> };

function CartaoDoEnvio({ envio, pessoaId, papel, enviando, aoAbrir, mandar }: PropsDoCartao) {
  const { id, texto, em, desfeito, situacao, erro, gravado } = envio;
  const tipo = tipoDe(envio);
  const dica = tipo?.dica?.(envio, papel);
  const conferir = situacao === 'recusado' ? tipo?.conferir?.(envio) : null;
  const naoEntrou = desfeito && !gravado;
  const dialogo = useRef<HTMLDialogElement>(null);
  const [mudando, setMudando] = useState(false);
  const [falha, setFalha] = useState<string>();

  // `acao` devolve o aviso, quando não deu.
  async function confirmar(acao: () => Promise<string | void>) {
    if (mudando) return;
    setMudando(true);
    const aviso = await acao().catch(() => NAO_DEU);
    setMudando(false);
    setFalha(aviso ?? undefined);
    if (aviso) return;
    dialogo.current?.close();
    // A pergunta pode já ter saído da página junto com o botão.
    aoAbrir(null);
  }
  const aoDesfazer = () =>
    confirmar(async () => {
      if (!(await desfazer(id, pessoaId))) return 'Este lançamento já chegou. Para tirar, anule em Coleta.';
      void mandar();
    });

  const pergunta = {
    dialogo, enviando: mudando, erro: falha,
    onAbrir: () => {
      setFalha(undefined);
      aoAbrir(envio);
    },
    onFechar: () => aoAbrir(null),
  };
  return (
    <li className={styles.cartao}>
      <p className={styles.texto}>{texto}</p>
      <p className={styles.hora}>{diaEHora(new Date(em).toISOString())}</p>
      {situacao === 'recusado' && <p className={styles.erro}>{naoEntrou ? NAO_ENTROU : erro}</p>}
      {desfeito && situacao !== 'recusado' && <p className={styles.situacao}>Desfeito. Vai entrar como anulado.</p>}
      {enviando && <p className={styles.situacao}>Enviando</p>}
      {dica && <p>{dica}</p>}
      {conferir && (
        <Link href={conferir.caminho} prefetch={false} className={`${botao.button} ${botao.secundaria}`} aria-label={`${conferir.texto}: ${texto}`}>
          {conferir.texto}
        </Link>
      )}
      {situacao === 'recusado' && (
        <Confirmacao
          {...pergunta}
          gatilho="Tirar da lista"
          nomeDoGatilho={`Tirar da lista: ${texto}`}
          pergunta="Tirar da lista?"
          explicacao={explicacaoDeTirar(envio)}
          acao="Tirar da lista"
          onConfirmar={() => void confirmar(() => tirar(id, pessoaId))}
        />
      )}
      {situacao !== 'recusado' && !desfeito && tipo?.desfaz && (
        <Confirmacao
          {...pergunta}
          gatilho="Desfazer"
          nomeDoGatilho={`Desfazer: ${texto}`}
          pergunta="Desfazer este lançamento?"
          explicacao={`${texto}. Ele vai entrar como anulado e não conta.`}
          acao="Desfazer"
          onConfirmar={() => void aoDesfazer()}
        />
      )}
    </li>
  );
}

// O que foi tocado some quando é enviado, desfeito ou tirado, e o foco ficaria perdido no começo da página.
// Vai para o título da seção `preferida` ou, sem ela, para o que houver.
function useFocoNoQueFicou(tela: RefObject<HTMLElement | null>, preferida: string) {
  const tocou = useRef(false);
  useEffect(() => {
    const { activeElement } = document;
    if (!tocou.current || (activeElement && activeElement !== document.body)) return;
    const titulo = tela.current?.querySelector<HTMLElement>(`[data-foco="${preferida}"]`) ?? tela.current?.querySelector<HTMLElement>('[data-foco]');
    titulo?.focus();
  });
  return () => {
    tocou.current = true;
  };
}

const ESPERA_DA_LEITURA_MS = 3000;

// A leitura leva um instante. Só depois dele vale dizer que o aparelho não deixou.
function SemLer() {
  const [demorou, setDemorou] = useState(false);
  useEffect(() => {
    const relogio = setTimeout(() => setDemorou(true), ESPERA_DA_LEITURA_MS);
    return () => clearTimeout(relogio);
  }, []);
  return <div role="alert">{demorou && <p>Não foi possível ver os envios guardados neste aparelho. Feche e abra o app.</p>}</div>;
}

function EnviosDe({ usuario: { id: pessoaId, papel } }: { usuario: Usuario }) {
  const lida = useFila(pessoaId);
  const { enviando, falha: doEnvio } = useAndamentoDaFila();
  const { falha: daSessao } = useQuemEntrou();
  const { data: confirmada, refetch } = useSessao();
  const mandar = useMandarFila();
  const [tentando, setTentando] = useState(false);
  // O da pergunta aberta continua na tela, mesmo se chegar no meio: é nela que a pessoa fica sabendo.
  const [aberto, setAberto] = useState<Envio | null>(null);
  const [ultimo, setUltimo] = useState<string>(AGUARDANDO);
  const tela = useRef<HTMLDivElement>(null);
  const marcarToque = useFocoNoQueFicou(tela, ultimo);
  const id = useId();

  function aoAbrir(envio: Envio | null) {
    marcarToque();
    setAberto(envio);
    if (envio) setUltimo(secaoDe(envio));
  }

  async function aoTentar() {
    if (tentando) return;
    marcarToque();
    setTentando(true);
    // Se o aparelho não deixar mudar, ainda dá para enviar os que esperam.
    await tentarDeNovo(pessoaId).catch(() => {});
    // Ainda não confirmada: a resposta da sessão já envia (EnviarFila).
    if (confirmada) await mandar();
    else await refetch({ cancelRefetch: false });
    setTentando(false);
  }

  // Ainda não foi lida, ou o aparelho não deixou ler. Dizer "Tudo enviado." seria afirmar o que não se sabe.
  if (!lida) return <SemLer />;
  // Mudou por outro caminho e a pergunta saiu da página: o guardado não vale mais.
  const agora = aberto && lida.find((envio) => envio.id === aberto.id);
  if (agora && agora.situacao !== 'enviado' && (agora.situacao !== aberto.situacao || agora.desfeito !== aberto.desfeito)) setAberto(null);
  const mostrados = lida.filter(({ situacao }) => situacao !== 'enviado');
  if (aberto && !mostrados.some((envio) => envio.id === aberto.id)) {
    mostrados.push(aberto);
    mostrados.sort((a, b) => a.ordem! - b.ordem!);
  }
  const secoes = [RECUSADOS, AGUARDANDO].map((nome) => ({ nome, envios: mostrados.filter((envio) => secaoDe(envio) === nome) })).filter(({ envios }) => envios.length > 0);
  const falha = daSessao ?? doEnvio;

  return (
    <div ref={tela} className={styles.tela}>
      {secoes.length > 0 && <AvisoReservado className={styles.situacao} normal="Está tudo guardado neste aparelho." textos={[SEM_CONEXAO, FORA_DO_AR]} aviso={avisoDe(falha)} />}
      {secoes.length === 0 && (
        <p data-foco="vazia" tabIndex={-1} className={styles.vazia}>
          Tudo enviado.
        </p>
      )}
      {secoes.map(({ nome, envios }, i) => (
        <section key={nome} aria-labelledby={`${id}-${i}`} className={styles.secao}>
          <h2 data-foco={nome} id={`${id}-${i}`} tabIndex={-1} className={styles.titulo}>
            {`${nome} (${envios.length})`}
          </h2>
          <ul className={styles.lista}>
            {envios.map((envio) => (
              <CartaoDoEnvio key={envio.id} envio={envio} pessoaId={pessoaId} papel={papel} enviando={enviando === envio.id} aoAbrir={aoAbrir} mandar={mandar} />
            ))}
          </ul>
        </section>
      ))}
      {secoes.length > 0 && (
        <AcaoDaTela>
          <Button loading={tentando} onClick={() => void aoTentar()}>
            Tentar de novo
          </Button>
        </AcaoDaTela>
      )}
    </div>
  );
}

// O que ainda não saiu deste aparelho, só de quem entrou.
export default function Envios() {
  const { usuario } = useQuemEntrou();
  return usuario ? <EnviosDe key={usuario.id} usuario={usuario} /> : null;
}

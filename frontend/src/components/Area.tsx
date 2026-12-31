'use client';

import { ArrowLeft, CircleAlert, CircleCheck, Clock, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from 'react';
import { FimDoConteudo, LugarDaAcao } from '@/components/AcaoDaTela';
import EnviarFila from '@/components/EnviarFila';
import SemPessoa from '@/components/SemPessoa';
import { situacaoDoErro } from '@/components/TelaSituacao';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import { comPeriodo, useUltimoPeriodo } from '@/lib/financeiro';
import { faixasEmBaixo, presoEmBaixo, recomecarFolga } from '@/lib/margemDoFoco';
import { useAviso, useFalhas } from '@/lib/memoria';
import { useOrigemDaNota } from '@/lib/notas';
import { ehDaEquipe } from '@/lib/papeis';
import { useQuemEntrou } from '@/lib/sessao';
import { ENVIOS, FINANCEIRO, menuDe, noMenu, NOTA_ABERTA, podeVer, telaDe, telaDeCima, telaInicial, type Tela } from '@/lib/telas';
import { useFaltaEnviar } from '@/lib/useFaltaEnviar';
import { semResposta } from '@/services/api';
import type { Papel } from '@/types/api';
import styles from './Area.module.css';

const CONTA = '/conta/';
// Tempo para o leitor de tela conhecer a região do aviso antes de o texto entrar nela.
const REGIAO_MS = 100;

function MenuDeBaixo({ papel, tela }: { papel: Papel; tela: Tela }) {
  const atual = noMenu(papel, tela);
  const situacaoDe = (caminho: string) => {
    if (caminho === tela.caminho) return 'page';
    return caminho === atual ? true : undefined;
  };
  return (
    <nav aria-label="Menu" className={styles.menu}>
      {menuDe(papel).map(({ caminho, titulo, Icone }) => (
        // Sem `prefetch`: a busca adiantada pede arquivos que o build grava com outro nome.
        <Link key={caminho} href={caminho} prefetch={false} aria-current={situacaoDe(caminho)} className={styles.item}>
          <Icone aria-hidden="true" />
          {titulo}
        </Link>
      ))}
    </nav>
  );
}

function Topo({ papel, tela, titulo }: { papel: Papel; tela: Tela; titulo: Ref<HTMLHeadingElement> }) {
  const router = useRouter();
  const [origemDaNota] = useOrigemDaNota();
  const [periodo] = useUltimoPeriodo();
  const deCima = (tela.caminho === NOTA_ABERTA && origemDaNota) || telaDeCima(papel, tela);
  // Financeiro reabre no período em que estava.
  const destino = deCima === FINANCEIRO ? comPeriodo(deCima, periodo) : deCima;
  // Lido só no toque: `useSearchParams` aqui exigiria Suspense em todas as telas.
  const voltar = (event: MouseEvent) => {
    const busca = new URLSearchParams(window.location.search);
    const id = tela.voltarCom && busca.get(tela.voltarCom);
    if (!id) return;
    event.preventDefault();
    const data = busca.get('data');
    router.push(`${deCima}?id=${encodeURIComponent(id)}${data ? `&data=${encodeURIComponent(data)}` : ''}`);
  };
  return (
    <header className={styles.topo}>
      {destino && (
        <Link href={destino} prefetch={false} onClick={voltar} className={`${styles.atalho} ${styles.voltar}`}>
          <ArrowLeft aria-hidden="true" />
          Voltar
        </Link>
      )}
      <h1 ref={titulo} tabIndex={-1} className={styles.titulo}>
        {tela.titulo}
      </h1>
      <Link href={CONTA} prefetch={false} aria-current={tela.caminho === CONTA ? 'page' : undefined} className={styles.atalho}>
        <UserRound aria-hidden="true" />
        Conta
      </Link>
    </header>
  );
}

const Aviso = ({ texto, escondido = false }: { texto: string; escondido?: boolean }) => (
  <p className={styles.aviso} style={escondido ? { visibility: 'hidden' } : undefined}>
    <CircleCheck aria-hidden="true" />
    {texto}
  </p>
);

// Moldura de tudo que exige login. O conteúdo só entra na página depois de saber quem é e conferir a tabela de telas.
export default function Area({ children }: { children: ReactNode }) {
  const router = useRouter();
  const tela = telaDe(usePathname());
  const { usuario, confirmadaEm, falha, tentando, tentarDeNovo } = useQuemEntrou();
  const papel = usuario?.papel;
  const semSessao = usuario === null;
  const pode = papel !== undefined && podeVer(papel, tela);
  const daEquipe = pode && usuario && ehDaEquipe(papel) ? usuario.id : null;
  const caminho = pode ? tela.caminho : null;
  const titulo = useRef<HTMLHeadingElement>(null);
  const caminhoAnterior = useRef<string | null>(null);
  const [regiaoPronta, setRegiaoPronta] = useState(false);
  const [lugarDaAcao, setLugarDaAcao] = useState<HTMLElement | null>(null);
  const [fimDoConteudo, setFimDoConteudo] = useState<HTMLElement | null>(null);
  const { aviso, esquecerAviso } = useAviso();
  const { falhas, esquecerFalhas } = useFalhas();
  const falta = useFaltaEnviar(caminho === ENVIOS ? null : daEquipe);
  // O aviso que veio junto com a tela fica em cima. O que chega depois, com a pessoa já nela, vai para baixo, com as faixas.
  const comATela = aviso?.tela === caminho ? aviso : null;
  const [aberta, setAberta] = useState({ caminho, aviso: comATela, passado: null as typeof aviso });
  // O que não é de tela nenhuma ficou na anterior.
  if (aberta.caminho !== caminho) setAberta({ caminho, aviso: comATela, passado: aberta.caminho && aviso?.tela === null ? aviso : null });
  const avisoDaqui = aviso && aviso !== aberta.passado && (aviso.tela ?? caminho) === caminho ? aviso : null;
  const emCima = aberta.aviso === avisoDaqui;

  useLayoutEffect(recomecarFolga, [caminho]);

  // Vindo de `/` sem internet, a falha já é conhecida quando a moldura entra na página.
  useEffect(() => {
    const espera = setTimeout(() => setRegiaoPronta(true), REGIAO_MS);
    return () => clearTimeout(espera);
  }, []);

  useEffect(() => {
    if (papel && !pode) router.replace(telaInicial(papel));
    // Se alguém já apareceu aqui, a conta mudou, e a TrocaDeConta recomeça a página.
    else if (semSessao && !caminhoAnterior.current) {
      const { pathname, search } = window.location;
      router.replace(`/entrar/?voltar=${encodeURIComponent(pathname + search)}`);
    }
  }, [papel, pode, semSessao, router]);

  // Ao trocar de tela, o leitor continua do título. Na primeira abertura, o foco fica onde o navegador põe.
  useEffect(() => {
    if (!caminho) return;
    if (caminhoAnterior.current && caminhoAnterior.current !== caminho) titulo.current?.focus({ preventScroll: true });
    caminhoAnterior.current = caminho;
  }, [caminho]);

  // O aviso é da tela aonde a pessoa chegou, e some quando ela sai.
  useEffect(() => {
    if (caminho) return () => esquecerAviso(caminho);
  }, [caminho, esquecerAviso]);

  // Embaixo, um aviso por vez: juntos, com letra ampliada, tomariam a tela. Quem espera aparece quando o da frente sai. A ordem é
  // a falha que pede "Entendi", a conexão, que já diz o que falta enviar, a fila com recusado, o aviso de sucesso, a fila e a versão nova (globals.css).
  const haFalhas = pode && falhas.length > 0;
  const conexao = pode && falha && regiaoPronta && !haFalhas ? situacaoDoErro(falha) : null;
  const sucesso = haFalhas || conexao || emCima || (regiaoPronta && falta?.haRecusado) ? null : avisoDaqui;
  const naFila = regiaoPronta && !haFalhas && !sucesso ? falta : null;
  const IconeDaFaixa = conexao?.Icone ?? (naFila?.haRecusado ? CircleAlert : Clock);
  return (
    <>
      {/* O cliente e o fornecedor não têm fila: o banco dela nem é aberto. */}
      {daEquipe && <EnviarFila key={daEquipe} pessoaId={daEquipe} confirmadaEm={confirmadaEm} />}
      {pode && <Topo papel={papel} tela={tela} titulo={titulo} />}
      {/* Sempre na página, mesmo vazia: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
      <div role="status" className={styles.regiao}>
        {/* Trocado por outro na mesma tela, só guarda o lugar. */}
        {aberta.aviso && <Aviso texto={aberta.aviso.texto} escondido={!emCima} />}
        {/* À vista logo acima da ação e do menu, por cima do fim da página: entrar ou sair não move nada. */}
        {(conexao || sucesso || naFila) && (
          <div ref={faixasEmBaixo} data-faixas="" className={styles.faixas}>
            {sucesso && <Aviso texto={sucesso.texto} />}
            {(conexao || naFila) && (
              <div className={`${styles.faixa} ${conexao ? (naFila ? styles.dupla : '') : naFila?.haRecusado ? styles.recusados : styles.fila}`}>
                <p className={styles.falha}>
                  <IconeDaFaixa aria-hidden="true" />
                  {conexao && naFila ? `${falha && semResposta(falha) ? 'Sem conexão com o sistema.' : 'O sistema está fora do ar.'} ${naFila.texto}.` : (conexao?.texto ?? naFila?.texto)}
                </p>
                <div className={styles.acoes}>
                  {conexao && (
                    <Button variant="destaque" loading={tentando} onClick={tentarDeNovo}>
                      Tentar de novo
                    </Button>
                  )}
                  {naFila && (
                    <Link href={ENVIOS} prefetch={false} aria-label="Ver envios" className={`${botao.button} ${botao.destaque}`}>
                      Ver
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {pode ? (
        <LugarDaAcao value={lugarDaAcao}>
          <main className={styles.conteudo}>
            <FimDoConteudo value={fimDoConteudo}>{children}</FimDoConteudo>
            <div ref={setFimDoConteudo} className={styles.fim} />
          </main>
          {haFalhas && (
            <div ref={faixasEmBaixo} data-faixas="" role="alert" className={`${styles.faixas} ${styles.falhas}`}>
              {falhas.map((texto, i) => (
                <p key={i} className={styles.falha}>
                  <CircleAlert aria-hidden="true" />
                  {texto}
                </p>
              ))}
              <Button variant="secundaria" onClick={esquecerFalhas}>
                Entendi
              </Button>
            </div>
          )}
          <div ref={presoEmBaixo} className={styles.base}>
            <div ref={setLugarDaAcao} className={styles.acao} />
            <MenuDeBaixo papel={papel} tela={tela} />
          </div>
        </LugarDaAcao>
      ) : (
        <SemPessoa falha={usuario === undefined ? falha : null} tentando={tentando} tentarDeNovo={tentarDeNovo} />
      )}
    </>
  );
}

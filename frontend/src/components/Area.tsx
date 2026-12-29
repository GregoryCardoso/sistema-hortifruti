'use client';

import { ArrowLeft, CircleAlert, CircleCheck, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from 'react';
import { LugarDaAcao } from '@/components/AcaoDaTela';
import SemPessoa from '@/components/SemPessoa';
import { situacaoDoErro } from '@/components/TelaSituacao';
import Button from '@/components/ui/Button';
import { presoEmBaixo } from '@/lib/margemDoFoco';
import { useAviso, useFalhas } from '@/lib/memoria';
import { useQuemEntrou } from '@/lib/sessao';
import { menuDe, podeVer, telaDe, telaInicial, type Tela } from '@/lib/telas';
import type { Papel } from '@/types/api';
import styles from './Area.module.css';

const CONTA = '/conta/';
// Tempo para o leitor de tela conhecer a região do aviso antes de o texto entrar nela.
const REGIAO_MS = 100;

function MenuDeBaixo({ papel, tela }: { papel: Papel; tela: Tela }) {
  const situacaoDe = (caminho: string) => {
    if (caminho === tela.caminho) return 'page';
    return tela.caminho.startsWith(caminho) ? true : undefined;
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

function Topo({ tela, titulo }: { tela: Tela; titulo: Ref<HTMLHeadingElement> }) {
  const router = useRouter();
  // Lido só no toque: `useSearchParams` aqui exigiria Suspense em todas as telas.
  const voltar = (event: MouseEvent) => {
    const id = tela.voltarCom && new URLSearchParams(window.location.search).get(tela.voltarCom);
    if (!id) return;
    event.preventDefault();
    router.push(`${tela.dentroDe}?id=${encodeURIComponent(id)}`);
  };
  return (
    <header className={styles.topo}>
      {tela.dentroDe && (
        <Link href={tela.dentroDe} prefetch={false} onClick={voltar} className={`${styles.atalho} ${styles.voltar}`}>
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

// Moldura de tudo que exige login. O conteúdo só entra na página depois de saber quem é e conferir a tabela de telas.
export default function Area({ children }: { children: ReactNode }) {
  const router = useRouter();
  const tela = telaDe(usePathname());
  const { usuario, falha, tentando, tentarDeNovo } = useQuemEntrou();
  const papel = usuario?.papel;
  const semSessao = usuario === null;
  const pode = papel !== undefined && podeVer(papel, tela);
  const caminho = pode ? tela.caminho : null;
  const titulo = useRef<HTMLHeadingElement>(null);
  const caminhoAnterior = useRef<string | null>(null);
  const [regiaoPronta, setRegiaoPronta] = useState(false);
  const [lugarDaAcao, setLugarDaAcao] = useState<HTMLElement | null>(null);
  const { aviso, esquecerAviso } = useAviso();
  const { falhas, esquecerFalhas } = useFalhas();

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

  const faixa = pode && falha && regiaoPronta ? situacaoDoErro(falha) : null;
  return (
    <>
      {pode && <Topo tela={tela} titulo={titulo} />}
      {/* Sempre na página, mesmo vazia: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
      <div role="status">
        {faixa && (
          <div className={styles.faixa}>
            <p className={styles.falha}>
              <faixa.Icone aria-hidden="true" />
              {faixa.texto}
            </p>
            <Button variant="destaque" loading={tentando} onClick={tentarDeNovo}>
              Tentar de novo
            </Button>
          </div>
        )}
        {aviso && (aviso.tela ?? caminho) === caminho && (
          <p className={styles.aviso}>
            <CircleCheck aria-hidden="true" />
            {aviso.texto}
          </p>
        )}
      </div>
      {pode ? (
        <LugarDaAcao value={lugarDaAcao}>
          <main className={styles.conteudo}>{children}</main>
          <div ref={presoEmBaixo} className={styles.base}>
            {/* Embaixo, à vista em qualquer ponto da página. */}
            {falhas.length > 0 && (
              <div role="alert" className={styles.falhas}>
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

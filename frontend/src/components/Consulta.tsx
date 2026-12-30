'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import Link from 'next/link';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FimDoConteudo } from '@/components/AcaoDaTela';
import { situacaoDoErro } from '@/components/TelaSituacao';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import { avisoPreso, naoEncolher } from '@/lib/margemDoFoco';
import { semResposta, sessaoPerdida } from '@/services/api';
import styles from './Consulta.module.css';

const LISTA_ANTIGA = 'Não foi possível atualizar. A lista pode estar antiga.';

// Antes disso, a resposta chega e o aviso só piscaria.
const DEMORA_MS = 1000;

// `true` depois de um segundo de `ativo` seguido.
export function useDemora(ativo: boolean): boolean {
  const [demorou, setDemorou] = useState(false);
  useEffect(() => {
    if (!ativo) return;
    const espera = setTimeout(() => setDemorou(true), DEMORA_MS);
    return () => {
      clearTimeout(espera);
      setDemorou(false);
    };
  }, [ativo]);
  return ativo && demorou;
}

// Antes disso, ninguém viu o conteúdo a tempo de tocar nele.
const DA_PARA_TOCAR_MS = 200;

// Sempre à vista, no fim do conteúdo e acima das faixas. O lugar continua depois que o aviso some: sair também não move a página.
function PresoEmBaixo({ children }: { children: ReactNode }) {
  const fim = useContext(FimDoConteudo);
  const preso = (
    <div ref={naoEncolher} className={`${styles.preso} ${children ? '' : styles.vazio}`}>
      {children && <div ref={avisoPreso}>{children}</div>}
    </div>
  );
  return fim ? createPortal(preso, fim) : preso;
}

export const Carregando = () => <p className={styles.situacao}>Carregando...</p>;

// O que a tela pediu não existe. Leva para a lista.
export function NaoEncontrado({ texto, caminho, acao }: { texto: string; caminho: string; acao: string }) {
  return (
    <div className={styles.situacao}>
      <p className={styles.texto}>{texto}</p>
      <Link href={caminho} replace prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
        {acao}
      </Link>
    </div>
  );
}

type Props<T> = {
  consulta: Pick<UseQueryResult<T>, 'data' | 'error' | 'refetch'> & { isFetching?: boolean };
  // Falhou ao atualizar, mas há o que mostrar: `false` se o próprio conteúdo avisa.
  avisarAntiga?: boolean;
  textoAntiga?: string;
  // Sem resposta do servidor e sem nada para mostrar, no lugar do texto comum.
  textoSemInternet?: string;
  // Há o que mostrar, mas a resposta demora. Sem ele, a tela não avisa.
  textoAtualizando?: string;
  // `antiga`: já há um aviso desta consulta. A de dentro não precisa de outro.
  children: (dados: T, antiga: boolean) => ReactNode;
};

// Carregando, falha com "Tentar de novo" ou o conteúdo de uma consulta.
export default function Consulta<T>({ consulta, avisarAntiga = true, textoAntiga = LISTA_ANTIGA, textoSemInternet, textoAtualizando, children }: Props<T>) {
  const { data, error, refetch, isFetching = false } = consulta;
  // A consulta perde o erro ao ser refeita. Guardado, o aviso não pisca e o botão não perde o foco.
  const [tentando, setTentando] = useState<Error | null>(null);
  const falha = error ?? tentando;
  const atualizando = useDemora(textoAtualizando !== undefined && data !== undefined && isFetching && !falha);

  // Depois de aparecer uma vez, "Procurando..." também guarda o lugar.
  const [demorou, setDemorou] = useState(false);
  if (atualizando && !demorou) setDemorou(true);

  // O aviso que vem junto com o conteúdo fica em cima dele. O que chega depois fica embaixo: em cima, empurraria o que a pessoa vai tocar.
  const temFalhaAntiga = data !== undefined && falha !== null && avisarAntiga;
  const [visto, setVisto] = useState(false);
  const [lugar, setLugar] = useState<'cima' | 'embaixo' | null>(null);
  if (temFalhaAntiga && !lugar) setLugar(visto ? 'embaixo' : 'cima');
  const mostrando = data !== undefined;
  useEffect(() => {
    if (!mostrando) return;
    const espera = setTimeout(() => setVisto(true), DA_PARA_TOCAR_MS);
    return () => clearTimeout(espera);
  }, [mostrando]);

  const tentarDeNovo = (
    <Button
      variant="secundaria"
      loading={tentando !== null}
      onClick={() => {
        setTentando(falha);
        void refetch().finally(() => setTentando(null));
      }}
    >
      Tentar de novo
    </Button>
  );

  if (data !== undefined) {
    const antiga = temFalhaAntiga && (
      <>
        <p role="alert" className={`${styles.texto} ${styles.alerta}`}>
          <WifiOff aria-hidden="true" />
          {textoAntiga}
        </p>
        {tentarDeNovo}
      </>
    );
    return (
      <>
        {/* Depois de resolvido, o lugar continua ocupado: a lista não sobe debaixo do dedo. */}
        {lugar === 'cima' && (
          <div ref={naoEncolher} className={`${styles.antiga} ${antiga ? '' : styles.resolvida}`}>
            {antiga || <p className={styles.texto}>Atualizado.</p>}
          </div>
        )}
        {children(data, temFalhaAntiga)}
        {/* Sempre na página: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
        {textoAtualizando !== undefined && (
          <div ref={naoEncolher} role="status" className={`${styles.regiao} ${demorou ? styles.guardada : ''}`}>{atualizando && <p className={styles.atualizando}>{textoAtualizando}</p>}</div>
        )}
        {lugar === 'embaixo' && <PresoEmBaixo>{antiga && <div className={styles.compacta}>{antiga}</div>}</PresoEmBaixo>}
      </>
    );
  }
  // Sem sessão, a moldura já está encaminhando para Entrar.
  if (!falha || sessaoPerdida(falha)) return <Carregando />;
  const { texto, Icone, cor } = situacaoDoErro(falha);
  return (
    <div className={styles.situacao}>
      <p role="alert" className={`${styles.texto} ${styles[cor]}`}>
        <Icone aria-hidden="true" />
        {semResposta(falha) ? (textoSemInternet ?? texto) : texto}
      </p>
      {tentarDeNovo}
    </div>
  );
}

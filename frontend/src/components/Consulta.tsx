'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { situacaoDoErro } from '@/components/TelaSituacao';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import { sessaoPerdida } from '@/services/api';
import styles from './Consulta.module.css';

const LISTA_ANTIGA = 'Não foi possível atualizar. A lista pode estar antiga.';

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
  consulta: Pick<UseQueryResult<T>, 'data' | 'error' | 'refetch'>;
  // Falhou ao atualizar, mas há o que mostrar: `false` se o próprio conteúdo avisa.
  avisarAntiga?: boolean;
  textoAntiga?: string;
  children: (dados: T) => ReactNode;
};

// Carregando, falha com "Tentar de novo" ou o conteúdo de uma consulta.
export default function Consulta<T>({ consulta, avisarAntiga = true, textoAntiga = LISTA_ANTIGA, children }: Props<T>) {
  const { data, error, refetch } = consulta;
  // A consulta perde o erro ao ser refeita. Guardado, o aviso não pisca e o botão não perde o foco.
  const [tentando, setTentando] = useState<Error | null>(null);
  const falha = error ?? tentando;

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
    return (
      <>
        {falha && avisarAntiga && (
          <div className={styles.antiga}>
            <p role="alert" className={`${styles.texto} ${styles.alerta}`}>
              <WifiOff aria-hidden="true" />
              {textoAntiga}
            </p>
            {tentarDeNovo}
          </div>
        )}
        {children(data)}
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
        {texto}
      </p>
      {tentarDeNovo}
    </div>
  );
}

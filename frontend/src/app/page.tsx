'use client';

import { useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleX, LoaderCircle, WifiOff, type LucideIcon } from 'lucide-react';
import CaixaHortifruti from '@/components/CaixaHortifruti';
import Button from '@/components/ui/Button';
import { ApiRequestError, getHealth } from '@/services/api';
import styles from './page.module.css';

type Situacao = { texto: string; Icone: LucideIcon; cor: string };

const VERIFICANDO: Situacao = { texto: 'Verificando o sistema...', Icone: LoaderCircle, cor: styles.neutro };
const NO_AR: Situacao = { texto: 'Sistema no ar', Icone: CircleCheck, cor: styles.ok };
const FORA_DO_AR: Situacao = {
  texto: 'O sistema está fora do ar. Tente de novo em instantes.',
  Icone: CircleX,
  cor: styles.erro,
};
const SEM_INTERNET: Situacao = {
  texto: 'Sem conexão com o sistema. Confira sua internet.',
  Icone: WifiOff,
  cor: styles.alerta,
};

function situacaoDoErro(error: Error): Situacao {
  const semRede = error instanceof ApiRequestError && ['SEM_CONEXAO', 'TEMPO_ESGOTADO'].includes(error.code);
  return semRede ? SEM_INTERNET : FORA_DO_AR;
}

export default function PaginaInicial() {
  const { error, isPending, isFetching, refetch } = useQuery({ queryKey: ['health'], queryFn: getHealth });

  let situacao = NO_AR;
  if (isPending) situacao = VERIFICANDO;
  else if (error) situacao = situacaoDoErro(error);
  const { texto, Icone, cor } = situacao;

  return (
    <main className={styles.pagina}>
      <header className={styles.topo}>
        <div>
          <h1 className={styles.nome}>Pedidos</h1>
          <p className={styles.resumo}>Pedidos e entregas de hortifruti</p>
        </div>
        <CaixaHortifruti cheia={situacao === NO_AR} />
      </header>

      <div className={styles.situacao} aria-live="polite">
        <Icone className={`${styles.icone} ${cor}`} aria-hidden="true" />
        <p>{texto}</p>
      </div>

      <div className={styles.acao}>
        {/* `cancelRefetch: false`: o segundo toque aproveita a consulta que já está em andamento. */}
        <Button loading={isFetching} onClick={() => refetch({ cancelRefetch: false })}>
          Tentar de novo
        </Button>
      </div>
    </main>
  );
}

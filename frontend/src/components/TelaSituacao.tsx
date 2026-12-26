import { CircleX, LoaderCircle, WifiOff, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import CaixaHortifruti from '@/components/CaixaHortifruti';
import { semResposta } from '@/services/api';
import styles from './TelaSituacao.module.css';

export type Situacao = { texto: ReactNode; Icone: LucideIcon; cor: 'neutro' | 'erro' | 'alerta' | 'folha'; gira?: boolean };

export const VERIFICANDO: Situacao = { texto: 'Verificando o sistema...', Icone: LoaderCircle, cor: 'neutro', gira: true };
const FORA_DO_AR: Situacao = {
  texto: 'O sistema está fora do ar. Tente de novo em instantes.',
  Icone: CircleX,
  cor: 'erro',
};
const SEM_INTERNET: Situacao = {
  texto: 'Sem conexão com o sistema. Confira sua internet.',
  Icone: WifiOff,
  cor: 'alerta',
};

export function situacaoDoErro(error: Error): Situacao {
  return semResposta(error) ? SEM_INTERNET : FORA_DO_AR;
}

type Props = { titulo?: string; resumo?: string; situacao: Situacao; cheia?: boolean; children?: ReactNode };

// Tela sem formulário: nome, caixa, uma situação escrita e a ação embaixo.
export default function TelaSituacao({
  titulo = 'Pedidos',
  resumo = 'Pedidos e entregas de hortifruti',
  situacao: { texto, Icone, cor, gira },
  cheia = false,
  children,
}: Props) {
  return (
    <main className={styles.pagina}>
      <header className={styles.topo}>
        <div>
          <h1 className={styles.nome}>{titulo}</h1>
          {resumo && <p className={styles.resumo}>{resumo}</p>}
        </div>
        <CaixaHortifruti cheia={cheia} />
      </header>

      <div className={styles.situacao} aria-live="polite">
        <Icone className={`${styles.icone} ${styles[cor]} ${gira ? styles.gira : ''}`} aria-hidden="true" />
        <div className={styles.texto}>{texto}</div>
      </div>

      <div className={styles.acao}>{children}</div>
    </main>
  );
}

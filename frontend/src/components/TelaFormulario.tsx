import type { ReactNode } from 'react';
import CaixaHortifruti from '@/components/CaixaHortifruti';
import Formulario from '@/components/ui/Formulario';
import styles from './TelaFormulario.module.css';

type Props = {
  titulo: string;
  resumo?: string;
  cheia?: boolean;
  erro?: string;
  botao: string;
  enviando: boolean;
  onEnviar: () => void;
  rodape?: ReactNode;
  children: ReactNode;
};

// Mesma faixa verde da tela inicial, mais baixa para os campos caberem com o teclado aberto.
export default function TelaFormulario({ titulo, resumo, cheia = false, erro, botao, enviando, onEnviar, rodape, children }: Props) {
  return (
    <main className={styles.pagina}>
      <header className={styles.topo}>
        <h1 className={styles.titulo}>{titulo}</h1>
        <div className={styles.caixa}>
          <CaixaHortifruti cheia={cheia} />
        </div>
      </header>
      <Formulario className={styles.formulario} erro={erro} botao={botao} enviando={enviando} onEnviar={onEnviar} rodape={rodape}>
        {resumo && <p className={styles.resumo}>{resumo}</p>}
        {children}
      </Formulario>
    </main>
  );
}

import type { ReactNode, SubmitEventHandler } from 'react';
import CaixaHortifruti from '@/components/CaixaHortifruti';
import Button from '@/components/ui/Button';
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
  const aoEnviar: SubmitEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();
    onEnviar();
  };
  return (
    <main className={styles.pagina}>
      <header className={styles.topo}>
        <h1 className={styles.titulo}>{titulo}</h1>
        <div className={styles.caixa}>
          <CaixaHortifruti cheia={cheia} />
        </div>
      </header>
      <form className={styles.formulario} noValidate onSubmit={aoEnviar}>
        {resumo && <p className={styles.resumo}>{resumo}</p>}
        {children}
        <div className={styles.acao}>
          {erro && (
            <p role="alert" className={styles.erro}>
              {erro}
            </p>
          )}
          <Button type="submit" loading={enviando}>
            {botao}
          </Button>
          {rodape}
        </div>
      </form>
    </main>
  );
}

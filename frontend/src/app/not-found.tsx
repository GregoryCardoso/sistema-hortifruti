import Link from 'next/link';
import CaixaHortifruti from '@/components/CaixaHortifruti';
import botao from '@/components/ui/Button.module.css';
import styles from '@/components/TelaSituacao.module.css';

export default function PaginaNaoEncontrada() {
  return (
    <main className={styles.pagina}>
      <header className={styles.topo}>
        <div>
          <h1 className={styles.nome}>Página não encontrada</h1>
        </div>
        <CaixaHortifruti cheia={false} />
      </header>
      <div className={styles.situacao}>
        <p>Este endereço não existe. Volte para o início.</p>
      </div>
      <div className={styles.acao}>
        <Link href="/" className={`${botao.button} ${botao.principal}`}>
          Ir para o início
        </Link>
      </div>
    </main>
  );
}

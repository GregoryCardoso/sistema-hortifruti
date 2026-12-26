import CaixaHortifruti from '@/components/CaixaHortifruti';
import styles from './EmConstrucao.module.css';

export default function EmConstrucao() {
  return (
    <div className={styles.aviso}>
      <div className={styles.caixa}>
        <CaixaHortifruti cheia={false} />
      </div>
      <h2 className={styles.titulo}>Em construção</h2>
      <p>Esta tela ainda não está pronta.</p>
    </div>
  );
}

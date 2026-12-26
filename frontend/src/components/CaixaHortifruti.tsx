import styles from './CaixaHortifruti.module.css';

// Desenho da caixa de feira: cheia com o sistema no ar, vazia nos outros casos.
// É só apoio visual. O estado está sempre escrito na tela.
export default function CaixaHortifruti({ cheia }: { cheia: boolean }) {
  return (
    <svg className={styles.caixa} viewBox="0 0 280 184" aria-hidden="true" focusable="false">
      <path className={styles.fundo} d="M22 84h236v96H22z" />
      <g className={cheia ? styles.colheita : `${styles.colheita} ${styles.vazia}`}>
        <g className={styles.alface}>
          <path d="M140 108c-46 0-64-22-62-46 2-14 14-20 24-18 2-16 16-26 38-26s36 10 38 26c10-2 22 4 24 18 2 24-16 46-62 46z" />
          <path className={styles.nervura} d="M140 104V44M140 78l-24-18M140 78l24-18M140 94l-38-14M140 94l38-14" />
        </g>
        <g className={styles.tomate}>
          <circle cx="66" cy="78" r="31" />
          <circle cx="214" cy="78" r="31" />
          <path className={styles.cabinho} d="M66 58l-14-7 11 1 3-10 3 10 11-1zM214 58l-14-7 11 1 3-10 3 10 11-1z" />
        </g>
      </g>
      <path className={styles.ripa} d="M8 84h264v28H8zM12 118h256v28H12zM16 152h248v28H16z" />
      <path className={styles.canto} d="M30 84h16v96H30zM234 84h16v96h-16z" />
    </svg>
  );
}

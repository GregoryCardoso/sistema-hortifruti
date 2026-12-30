import styles from './AvisoReservado.module.css';

type Props = { textos: readonly string[]; normal: string; aviso: string | null; className?: string };

// Um aviso que pode chegar depois, em cima do que a pessoa vai tocar. O lugar já tem a altura do maior dos `textos`, com letra de
// qualquer tamanho, e mostra o `normal` enquanto não há aviso: trocar um pelo outro não move nada.
export default function AvisoReservado({ textos, normal, aviso, className = '' }: Props) {
  return (
    <div className={`${styles.lugar} ${className}`}>
      {[...new Set([normal, ...textos])].map((texto) => (
        <span key={texto} aria-hidden="true" data-texto={texto} className={styles.medida} />
      ))}
      {!aviso && <p>{normal}</p>}
      {/* Sempre na página: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
      <div role="status">{aviso && <p>{aviso}</p>}</div>
    </div>
  );
}

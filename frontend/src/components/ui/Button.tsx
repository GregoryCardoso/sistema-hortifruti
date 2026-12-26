import { LoaderCircle } from 'lucide-react';
import type { ComponentPropsWithRef } from 'react';
import styles from './Button.module.css';

type ButtonProps = ComponentPropsWithRef<'button'> & {
  loading?: boolean;
  variant?: 'principal' | 'secundaria' | 'destaque';
};

// Com `loading`, o botão ignora o toque, mas não perde o foco nem some para o leitor de tela.
export default function Button({
  loading = false,
  variant = 'principal',
  type = 'button',
  className,
  onClick,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={[styles.button, styles[variant], className].filter(Boolean).join(' ')}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={(event) => {
        if (loading) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {loading && <LoaderCircle className={styles.spinner} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

import { useId, type ComponentPropsWithRef } from 'react';
import styles from './Marcar.module.css';

type Props = Omit<ComponentPropsWithRef<'input'>, 'id' | 'type' | 'className'> & { rotulo: string; dica?: string };

// Caixa de marcar.
export default function Marcar({ rotulo, dica, ...props }: Props) {
  const id = useId();
  return (
    <div>
      <label className={styles.linha}>
        <input {...props} type="checkbox" aria-describedby={dica ? id : undefined} />
        <span>{rotulo}</span>
      </label>
      {dica && (
        <p id={id} className={styles.dica}>
          {dica}
        </p>
      )}
    </div>
  );
}

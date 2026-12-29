import { useId, type ComponentPropsWithRef } from 'react';
import styles from './Marcar.module.css';

type Props = Omit<ComponentPropsWithRef<'input'>, 'id' | 'type' | 'className'> & { rotulo: string; dica?: string; type?: 'checkbox' | 'radio' };

// Caixa de marcar ou, com `type="radio"` e o mesmo `name`, uma opção entre outras.
export default function Marcar({ rotulo, dica, type = 'checkbox', ...props }: Props) {
  const id = useId();
  return (
    <div>
      <label className={styles.linha}>
        <input {...props} type={type} aria-describedby={dica ? id : undefined} />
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

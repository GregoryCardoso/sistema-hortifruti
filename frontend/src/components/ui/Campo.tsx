'use client';

import { CircleAlert, Eye, EyeOff } from 'lucide-react';
import { useId, useState, type InputHTMLAttributes, type Ref } from 'react';
import styles from './Campo.module.css';

type CampoProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'> & {
  rotulo: string;
  erro?: string;
  dica?: string;
  ref?: Ref<HTMLInputElement>;
};

// Rótulo, campo, dica e erro. Com `type="password"`, ganha o botão "Mostrar senha".
export default function Campo({ rotulo, erro, dica, type = 'text', ...props }: CampoProps) {
  const id = useId();
  const [mostrar, setMostrar] = useState(false);
  const senha = type === 'password';
  const Olho = mostrar ? EyeOff : Eye;
  const descricao = [erro && `${id}-erro`, dica && `${id}-dica`].filter(Boolean).join(' ');

  return (
    <div className={styles.campo}>
      <div className={styles.topo}>
        <label htmlFor={id} className={styles.rotulo}>
          {rotulo}
        </label>
        {senha && (
          <button type="button" className={styles.mostrar} aria-controls={id} onClick={() => setMostrar(!mostrar)}>
            <Olho aria-hidden="true" />
            {mostrar ? 'Esconder senha' : 'Mostrar senha'}
          </button>
        )}
      </div>
      <input
        {...props}
        id={id}
        type={senha && mostrar ? 'text' : type}
        className={styles.entrada}
        aria-invalid={erro ? true : undefined}
        aria-describedby={descricao || undefined}
      />
      {erro && (
        <p id={`${id}-erro`} className={styles.erro}>
          <CircleAlert aria-hidden="true" />
          {erro}
        </p>
      )}
      {dica && (
        <p id={`${id}-dica`} className={styles.dica}>
          {dica}
        </p>
      )}
    </div>
  );
}

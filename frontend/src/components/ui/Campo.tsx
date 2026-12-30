'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes, type Ref } from 'react';
import styles from './Campo.module.css';
import CampoBase from './CampoBase';

type CampoProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'> & {
  rotulo: string;
  erro?: string;
  dica?: string;
  // Ver `CampoBase`.
  aviso?: string;
  ref?: Ref<HTMLInputElement>;
};

// Rótulo, campo, dica, aviso e erro. Com `type="password"`, ganha o botão "Mostrar senha".
export default function Campo({ rotulo, erro, dica, aviso, type = 'text', ...props }: CampoProps) {
  const [mostrar, setMostrar] = useState(false);
  const senha = type === 'password';
  const Olho = mostrar ? EyeOff : Eye;

  return (
    <CampoBase
      rotulo={rotulo}
      erro={erro}
      dica={dica}
      aviso={aviso}
      aoLado={
        senha &&
        ((id) => (
          <button type="button" className={styles.mostrar} aria-controls={id} onClick={() => setMostrar(!mostrar)}>
            <Olho aria-hidden="true" />
            {mostrar ? 'Esconder senha' : 'Mostrar senha'}
          </button>
        ))
      }
    >
      {(ligacao) => <input {...props} {...ligacao} type={senha && mostrar ? 'text' : type} className={styles.entrada} />}
    </CampoBase>
  );
}

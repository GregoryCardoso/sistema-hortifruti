import { CircleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import styles from './Campo.module.css';

type Ligacao = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };
type Props = {
  rotulo: string;
  erro?: string;
  dica?: string;
  aoLado?: false | ((id: string) => ReactNode);
  children: (ligacao: Ligacao) => ReactNode;
};

export function ErroDoCampo({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className={styles.erro}>
      <CircleAlert aria-hidden="true" />
      {children}
    </p>
  );
}

// Rótulo, dica e erro de um campo. `children` recebe o que liga o campo a eles.
export default function CampoBase({ rotulo, erro, dica, aoLado, children }: Props) {
  const id = useId();
  const descricao = [erro && `${id}-erro`, dica && `${id}-dica`].filter(Boolean).join(' ');
  return (
    <div>
      <div className={styles.topo}>
        <label htmlFor={id} className={styles.rotulo}>
          {rotulo}
        </label>
        {aoLado && aoLado(id)}
      </div>
      {children({ id, 'aria-invalid': erro ? true : undefined, 'aria-describedby': descricao || undefined })}
      {erro && <ErroDoCampo id={`${id}-erro`}>{erro}</ErroDoCampo>}
      {dica && (
        <p id={`${id}-dica`} className={styles.dica}>
          {dica}
        </p>
      )}
    </div>
  );
}

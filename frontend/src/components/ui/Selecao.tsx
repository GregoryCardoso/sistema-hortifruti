import { ChevronDown } from 'lucide-react';
import type { ComponentPropsWithRef } from 'react';
import styles from './Campo.module.css';
import CampoBase from './CampoBase';

type Props = Omit<ComponentPropsWithRef<'select'>, 'id' | 'className'> & { rotulo: string; erro?: string; dica?: string };

// `<select>` do aparelho, com rótulo, dica e erro iguais aos do Campo. As opções vão como filhas.
export default function Selecao({ rotulo, erro, dica, ...props }: Props) {
  return (
    <CampoBase rotulo={rotulo} erro={erro} dica={dica}>
      {(ligacao) => (
        <div className={styles.selecao}>
          <select {...props} {...ligacao} className={styles.entrada} />
          <ChevronDown aria-hidden="true" />
        </div>
      )}
    </CampoBase>
  );
}

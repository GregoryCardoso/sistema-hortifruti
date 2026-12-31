import { useId, type Ref } from 'react';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Marcar from '@/components/ui/Marcar';
import styles from '../fornecedores/Fornecedor.module.css';

type Props<T extends string> = {
  ref?: Ref<HTMLFieldSetElement>;
  titulo: string;
  name: string;
  opcoes: Record<T, string>;
  escolhida: T | null;
  // `null` só com `opcional`: tocar na marcada desmarca.
  onEscolher: (qual: T | null) => void;
  opcional?: boolean;
  erro?: string;
};

// Uma escolha entre poucas opções, todas à vista.
export default function Opcoes<T extends string>({ ref, titulo, name, opcoes, escolhida, onEscolher, opcional = false, erro }: Props<T>) {
  const id = useId();
  return (
    <fieldset ref={ref} tabIndex={-1} className={styles.metodos} aria-describedby={erro ? id : undefined}>
      <legend>{opcional ? `${titulo} (opcional)` : titulo}</legend>
      <div className={styles.opcoes}>
        {(Object.keys(opcoes) as T[]).map((qual) => (
          <Marcar
            key={qual}
            type="radio"
            name={name}
            rotulo={opcoes[qual]}
            checked={escolhida === qual}
            onChange={() => onEscolher(qual)}
            // O toque na marcada não dispara `onChange`.
            onClick={() => opcional && escolhida === qual && onEscolher(null)}
          />
        ))}
      </div>
      {erro && <ErroDoCampo id={id}>{erro}</ErroDoCampo>}
    </fieldset>
  );
}

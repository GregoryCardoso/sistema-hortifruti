import { useId, type InputHTMLAttributes, type Ref } from 'react';
import reservado from '@/components/AvisoReservado.module.css';
import campo from '@/components/ui/Campo.module.css';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import styles from './CampoDeDinheiro.module.css';

// `forte` é o que a conta deu. O outro é só uma dica.
export type LinhaDeBaixo = { texto: string; forte?: boolean };

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className' | 'type'> & {
  rotulo: string;
  linha: LinhaDeBaixo;
  // Os maiores textos que `linha` e `erro` podem ter, para o lugar já ter a altura deles.
  linhas: readonly LinhaDeBaixo[];
  erros: readonly string[];
  erro?: string;
  ref?: Ref<HTMLInputElement>;
};

// Um valor em reais, com uma linha embaixo. A linha e o erro dividem o mesmo lugar, que já tem a altura do maior:
// digitar e sair do campo não movem o que vem depois.
export default function CampoDeDinheiro({ rotulo, linha, linhas, erros, erro, ...props }: Props) {
  const id = useId();
  const classe = ({ forte }: LinhaDeBaixo) => (forte ? styles.forte : styles.suave);
  const medidas = [...linhas.map((uma) => [classe(uma), uma.texto]), ...erros.map((texto) => [styles.erro, texto])];
  return (
    <div>
      <div className={campo.topo}>
        <label htmlFor={id} className={campo.rotulo}>
          {rotulo}
        </label>
      </div>
      <input
        {...props}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        aria-invalid={erro ? true : undefined}
        aria-describedby={`${id}-embaixo`}
        className={campo.entrada}
      />
      <div className={`${reservado.lugar} ${styles.embaixo}`}>
        {medidas.map(([nome, texto]) => (
          <span key={texto} aria-hidden="true" data-texto={texto} className={`${reservado.medida} ${nome}`} />
        ))}
        <div id={`${id}-embaixo`} aria-live="polite">
          {erro ? <ErroDoCampo>{erro}</ErroDoCampo> : <p className={classe(linha)}>{linha.texto}</p>}
        </div>
      </div>
    </div>
  );
}

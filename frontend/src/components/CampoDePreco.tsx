import { useId, type InputHTMLAttributes, type Ref } from 'react';
import reservado from '@/components/AvisoReservado.module.css';
import campo from '@/components/ui/Campo.module.css';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import { ERROS_DO_PRECO, PRECO_MAXIMO, reais } from '@/lib/dinheiro';
import { MAXIMO, subtotal } from '@/lib/quantidade';
import styles from './CampoDePreco.module.css';

const emTexto = (centavos: number) => `Total ${reais(centavos)}`;

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className' | 'type'> & {
  rotulo: string;
  // Já conta com o preço digitado. `null` enquanto não dá para calcular.
  total: number | null;
  // No lugar do total, enquanto não há. `vazios` são todos os que podem aparecer.
  vazio: string;
  vazios?: readonly string[];
  // A que não muda com a tela aberta. Sem ela, guarda lugar para o maior total possível.
  quantidade?: number;
  erro?: string;
  ref?: Ref<HTMLInputElement>;
};

// Preço por unidade, com o total embaixo. O total, o texto de quando não há e o erro dividem o mesmo lugar, que já tem a altura do maior:
// digitar e sair do campo não movem o que vem depois.
export default function CampoDePreco({ rotulo, total, vazio, vazios = [vazio], quantidade = MAXIMO, erro, ...props }: Props) {
  const id = useId();
  const medidas = [...vazios.map((texto) => [styles.vazio, texto]), [styles.total, emTexto(subtotal(quantidade, PRECO_MAXIMO))], ...Object.values(ERROS_DO_PRECO).map((texto) => [styles.erro, texto])];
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
        {medidas.map(([classe, texto]) => (
          <span key={texto} aria-hidden="true" data-texto={texto} className={`${reservado.medida} ${classe}`} />
        ))}
        <div id={`${id}-embaixo`} aria-live="polite">
          {erro ? <ErroDoCampo>{erro}</ErroDoCampo> : <p className={total === null ? styles.vazio : styles.total}>{total === null ? vazio : emTexto(total)}</p>}
        </div>
      </div>
    </div>
  );
}

import { useId, type Ref } from 'react';
import Button from '@/components/ui/Button';
import campo from '@/components/ui/Campo.module.css';
import { ERROS_DO_PRECO, PRECO_MAXIMO, reais } from '@/lib/dinheiro';
import { FORMAS } from '@/lib/pedra';
import { METODOS } from '@/lib/recebimentos';
import type { Metodo } from '@/types/api';
import LinhaReservada from './LinhaReservada';
import styles from './Pedra.module.css';

// O maior valor que as três formas somam.
const MAIOR = reais(FORMAS.length * PRECO_MAXIMO);
export const naoBate = (diferenca: string) => `O recebido não bate com o total. ${diferenca}.`;
export const jaSomam = (valor: string) => `As outras formas já somam ${valor}.`;
export const SEM_VALOR = 'Digite quanto recebeu.';
const TEXTOS = [`Passou ${MAIOR}`, jaSomam(MAIOR)];
const ERROS = [...Object.values(ERROS_DO_PRECO), SEM_VALOR, naoBate(`Passou ${MAIOR}`)];

type Props = {
  textos: Record<Metodo, string>;
  errados: ReadonlySet<Metodo>;
  linha: string;
  erro?: string;
  campos: Record<Metodo, Ref<HTMLInputElement>>;
  onTocar: (qual: Metodo) => void;
  onDigitar: (qual: Metodo, texto: string) => void;
  onSair: (qual: Metodo) => void;
};

// Uma linha por forma: tocar no nome põe nela o que falta, e o campo aceita outro valor.
export default function ComoRecebeu({ textos, errados, linha, erro, campos, onTocar, onDigitar, onSair }: Props) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={`${id}-titulo`} className={styles.secao}>
      <div>
        <h2 id={`${id}-titulo`} className={styles.titulo}>
          Como recebeu
        </h2>
        <p className={styles.suave}>Toque na forma para pôr o que falta.</p>
      </div>
      {FORMAS.map((qual) => (
        <div key={qual} className={styles.forma}>
          <Button variant="secundaria" aria-label={`${METODOS[qual]}: pôr o que falta`} onClick={() => onTocar(qual)}>
            {METODOS[qual]}
          </Button>
          <input
            ref={campos[qual]}
            name={qual}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            maxLength={12}
            aria-label={`${METODOS[qual]}, em R$`}
            aria-invalid={errados.has(qual) || undefined}
            aria-describedby={`${id}-linha`}
            className={campo.entrada}
            value={textos[qual]}
            onChange={(event) => onDigitar(qual, event.target.value)}
            onBlur={() => onSair(qual)}
          />
        </div>
      ))}
      <LinhaReservada id={`${id}-linha`} texto={linha} erro={erro} textos={TEXTOS} erros={ERROS} />
    </div>
  );
}

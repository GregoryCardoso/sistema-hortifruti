import reservado from '@/components/AvisoReservado.module.css';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import styles from './Pedra.module.css';

type Props = { id?: string; texto: string; erro?: string; textos: readonly string[]; erros?: readonly string[] };

// Uma linha que muda com o que a pessoa digita. O texto e o erro dividem o mesmo lugar, que já tem a altura do maior: nada se move.
export default function LinhaReservada({ id, texto, erro, textos, erros = [] }: Props) {
  const medidas = [...textos.map((um) => [styles.forte, um]), ...erros.map((um) => [styles.erro, um])];
  return (
    <div className={reservado.lugar}>
      {medidas.map(([classe, um]) => (
        <span key={um} aria-hidden="true" data-texto={um} className={`${reservado.medida} ${classe}`} />
      ))}
      {/* Sempre na página: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
      <div id={id} aria-live="polite">
        {erro ? <ErroDoCampo>{erro}</ErroDoCampo> : <p className={styles.forte}>{texto}</p>}
      </div>
    </div>
  );
}

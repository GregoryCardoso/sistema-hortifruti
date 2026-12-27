import Button from '@/components/ui/Button';
import type { useEnvio } from '@/lib/envio';
import styles from './VerComoFicou.module.css';

// `recarga` fica com o formulário, que espera por ela.
type Props = { recarga: ReturnType<typeof useEnvio>; buscar: () => Promise<void> };

// Saída do formulário quando outra pessoa salvou antes. Dando certo, `buscar` recomeça o formulário.
export default function VerComoFicou({ recarga, buscar }: Props) {
  return (
    <>
      {recarga.erro && (
        <p role="alert" className={styles.falha}>
          {`Não foi possível ver como ficou. ${recarga.erro.message}`}
        </p>
      )}
      <Button variant="secundaria" loading={recarga.enviando} onClick={() => recarga.enviar(buscar)}>
        Ver como ficou
      </Button>
    </>
  );
}

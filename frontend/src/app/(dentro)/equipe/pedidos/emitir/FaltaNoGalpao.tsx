import { nomeDoProduto } from '@/lib/coleta';
import { mostrarQuantidade } from '@/lib/quantidade';
import type { FaltaDoProduto, FaltaNaNota } from '@/types/api';
import styles from '../Pedidos.module.css';

function Falta({ produto }: { produto: FaltaDoProduto }) {
  const { nestaNota, galpao, jaEmitido, falta, aChegar, contado } = produto;
  return (
    <li className={styles.fora}>
      <p>
        <strong>{`${nomeDoProduto(produto)}: ${falta > 1 ? 'faltam' : 'falta'} ${mostrarQuantidade(falta)}`}</strong>
      </p>
      <p>{`Nesta nota ${mostrarQuantidade(nestaNota)}, no galpão ${mostrarQuantidade(galpao)}, já emitido para outros ${mostrarQuantidade(jaEmitido)}.`}</p>
      <p>{`A chegar: ${mostrarQuantidade(aChegar)}`}</p>
      {!contado && <p>Este produto ainda não foi contado.</p>}
    </li>
  );
}

// Só avisa: quem decide emitir é o admin. `null` é quando não deu para conferir.
export default function FaltaNoGalpao({ estoque }: { estoque: FaltaNaNota | null }) {
  if (!estoque) return <p className={styles.falta}>Não deu para conferir o estoque.</p>;
  if (!estoque.ligado || estoque.faltas.length === 0) return null;
  return (
    <section aria-labelledby="falta-no-galpao" className={styles.falta}>
      <h3 id="falta-no-galpao" className={styles.dia}>
        Falta no galpão
      </h3>
      <ul className={styles.avisos}>
        {estoque.faltas.map((produto) => (
          <Falta key={produto.chave} produto={produto} />
        ))}
      </ul>
      <p>Dá para emitir assim mesmo.</p>
    </section>
  );
}

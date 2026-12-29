import type { ComponentProps } from 'react';
import Quantidade from '@/components/Quantidade';
import { reais } from '@/lib/dinheiro';
import { subtotal } from '@/lib/quantidade';
import styles from './ItemComQuantidade.module.css';

type Props = Pick<ComponentProps<typeof Quantidade>, 'onMudar' | 'errado' | 'onErrado'> & {
  nome: string;
  unidade: string;
  conteudo?: string | null;
  quantidade: number;
  // Vazio: o item não pode ser pedido, e só dá para tirar.
  preco: { centavos: number | null; aceitaFracao: boolean } | null;
  marcas?: string[];
  observacao?: string | null;
};

// Item de um pedido que a pessoa está montando ou mudando. Usar dentro de Cartoes. `onMudar(null)` tira.
export default function ItemComQuantidade({ nome, unidade, conteudo, quantidade, preco, marcas = [], observacao, onMudar, errado, onErrado }: Props) {
  return (
    <li className={styles.item}>
      <h3 className={styles.nome}>{nome}</h3>
      <p>{conteudo ? `${unidade} (${conteudo})` : unidade}</p>
      {marcas.map((texto) => (
        <p key={texto} className={styles.marca}>
          {texto}
        </p>
      ))}
      {observacao && <p>{`Observação: ${observacao}`}</p>}
      {preco && <Quantidade nome={`${nome}, ${unidade}`} aceitaFracao={preco.aceitaFracao} valor={quantidade} {...{ onMudar, errado, onErrado }} />}
      <div className={styles.pe}>
        <button type="button" className={styles.tirar} aria-label={`Tirar ${nome}, ${unidade}`} onClick={() => onMudar(null)}>
          Tirar
        </button>
        {preco && <p>{preco.centavos === null ? 'Preço a confirmar' : reais(subtotal(quantidade, preco.centavos))}</p>}
      </div>
    </li>
  );
}

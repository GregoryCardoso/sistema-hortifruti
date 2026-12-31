import { reais } from '@/lib/dinheiro';
import { mostrarQuantidade } from '@/lib/quantidade';
import type { MaisVendidos } from '@/types/api';
import styles from '../../fornecedores/Fornecedor.module.css';

// Já vêm do maior valor para o menor.
export default function Produtos({ vendidos: { produtos, soComTotalCentavos } }: { vendidos: MaisVendidos }) {
  return (
    <div className={styles.secao}>
      {produtos.length === 0 ? (
        <p>Nada vendido neste período.</p>
      ) : (
        <ol className={styles.linhas}>
          {produtos.map(({ chave, nome, unidade, conteudo, quantidade, valorCentavos }, i) => (
            <li key={chave} className={styles.linha}>
              <span className={styles.nome}>{`${i + 1}. ${nome}, ${unidade}${conteudo ? ` (${conteudo})` : ''}`}</span>
              <span className={styles.total}>
                <span>{mostrarQuantidade(quantidade)}</span>
                <strong>{reais(valorCentavos)}</strong>
              </span>
            </li>
          ))}
        </ol>
      )}
      {soComTotalCentavos > 0 && <p>{`Vendas na pedra só com o total, ${reais(soComTotalCentavos)}, ficam fora.`}</p>}
    </div>
  );
}

import Link from 'next/link';
import { hora } from '@/lib/datas';
import { mostrarQuantidade } from '@/lib/quantidade';
import { telaDeAnular, telaDeCorrigir } from '@/lib/telas';
import type { LancamentoDaColeta, LinhaDaColeta, Usuario } from '@/types/api';
import styles from './Coleta.module.css';

// "6 de João, 08:40, você" ou, com o `produto`, "6 Caixa de Tomate, de João, 08:40, você". O nome do colega só chega ao admin.
export const textoDoLancamento = ({ quantidade, fornecedor, lancadoEm, meu, lancadoPor = 'Outra pessoa' }: LancamentoDaColeta, produto?: Pick<LinhaDaColeta, 'nome' | 'unidade'>): string =>
  `${mostrarQuantidade(quantidade)}${produto ? ` ${produto.unidade} de ${produto.nome},` : ''} ${fornecedor ? `de ${fornecedor}` : 'sem fornecedor'}, ${hora(lancadoEm)}, ${meu ? 'você' : lancadoPor}`;

type Props = { lancamentos: LancamentoDaColeta[]; dia: string; usuario: Usuario; travada?: boolean };

// Os lançamentos de um produto no dia, com "Corrigir" e "Anular" nos que a pessoa pode. Quem confere de novo é a API. O antigo, sem fornecedor, só se anula.
export default function Lancados({ lancamentos, dia, usuario, travada = false }: Props) {
  return (
    <ul className={styles.lancados}>
      {lancamentos.map((lancamento) => {
        const { id, meu, fornecedor, motivoAnulacao } = lancamento;
        const texto = textoDoLancamento(lancamento);
        return (
          <li key={id} className={styles.lancado}>
            <span className={styles.texto}>
              {motivoAnulacao === null ? texto : <s>{texto}</s>}
              {motivoAnulacao !== null && <span className={styles.motivo}>{`Anulado: ${motivoAnulacao}`}</span>}
            </span>
            {motivoAnulacao === null && !travada && (meu || usuario.papel === 'admin') && (
              <span className={styles.acoes}>
                {fornecedor !== null && (
                  <Link href={telaDeCorrigir(id, dia)} prefetch={false} aria-label={`Corrigir ${texto}`} className={styles.atalho}>
                    Corrigir
                  </Link>
                )}
                <Link href={telaDeAnular(id, dia)} prefetch={false} aria-label={`Anular ${texto}`} className={styles.atalho}>
                  Anular
                </Link>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

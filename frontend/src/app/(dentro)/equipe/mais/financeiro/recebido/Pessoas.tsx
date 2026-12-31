import type { ReactNode } from 'react';
import { reais } from '@/lib/dinheiro';
import { METODOS, valorEm } from '@/lib/recebimentos';
import type { ContaDeRecebido, Formas, Metodo, RecebidoPorPessoa } from '@/types/api';
import styles from '../../fornecedores/Fornecedor.module.css';

const FORMAS = Object.keys(METODOS) as Metodo[];
const daForma = (formas: Formas, forma: Metodo) => formas[`${forma}Centavos`];

const Linha = ({ nome, centavos, className = '' }: { nome: string; centavos: number; className?: string }) => (
  <div className={`${styles.total} ${className}`}>
    <dt>{nome}</dt>
    <dd>{reais(centavos)}</dd>
  </div>
);

// O estornado só aparece se houver, e o que fica, só nas formas com estorno.
function Conta({ titulo, conta: { recebeu, estornado, fica }, children }: { titulo: string; conta: ContaDeRecebido; children?: ReactNode }) {
  const comEstorno = FORMAS.filter((forma) => daForma(estornado, forma) > 0);
  return (
    <dl className={`${styles.totais} ${styles.dados}`}>
      <Linha nome={titulo} centavos={recebeu.totalCentavos} className={styles.titulo} />
      {FORMAS.map((forma) => (
        <Linha key={forma} nome={METODOS[forma]} centavos={daForma(recebeu, forma)} />
      ))}
      {children}
      {comEstorno.length > 0 && (
        <div className={styles.total}>
          <dt>Estornado:</dt>
          <dd>{comEstorno.map((forma) => valorEm(daForma(estornado, forma), forma)).join(', ')}</dd>
        </div>
      )}
      {comEstorno.map((forma) => (
        <Linha key={`fica-${forma}`} nome={`Fica em ${forma === 'pix' ? METODOS.pix : METODOS[forma].toLowerCase()}`} centavos={daForma(fica, forma)} />
      ))}
    </dl>
  );
}

export default function Pessoas({ recebido: { pessoas, total } }: { recebido: RecebidoPorPessoa }) {
  if (pessoas.length === 0) return <p>Ninguém recebeu nada neste período.</p>;
  return (
    <div className={styles.tela}>
      <section aria-label="Total" className={styles.dados}>
        <Conta titulo="Total" conta={total} />
        {total.estornado.totalCentavos > 0 && <p className={styles.suave}>Estorno conta no dia em que foi feito.</p>}
      </section>
      <ul aria-label="Pessoas" className={styles.linhas}>
        {pessoas.map((pessoa) => (
          <li key={pessoa.id} className={styles.linha}>
            <Conta titulo={pessoa.nome} conta={pessoa}>
              <Linha nome="Notas" centavos={pessoa.notas.totalCentavos} />
              <Linha nome="Pedra" centavos={pessoa.pedra.totalCentavos} />
            </Conta>
          </li>
        ))}
      </ul>
    </div>
  );
}

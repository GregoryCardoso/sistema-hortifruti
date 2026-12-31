import type { UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import Consulta from '@/components/Consulta';
import type { Dias, Periodo } from '@/lib/financeiro';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import styles from '../fornecedores/Fornecedor.module.css';
import EscolherPeriodo, { recusaDoPeriodo } from './EscolherPeriodo';

type Props<T> = {
  periodo: Periodo;
  onMudar: (novo: Periodo) => void;
  consulta: UseQueryResult<T>;
  // Muda com tudo o que muda a consulta: a falha de uma não fica à vista em outra.
  chave: string;
  // Outra escolha da tela, embaixo do período.
  campos?: ReactNode;
  children: (dados: T) => ReactNode;
};

// O período em cima, sempre parado, e o que ele mostra embaixo: só isso troca por "Carregando...".
export default function DoPeriodo<T extends Dias & { hoje: string }>({ periodo, onMudar, consulta, chave, campos, children }: Props<T>) {
  const { data, error, dataUpdatedAt } = consulta;
  // O dia de hoje é o da resposta mais nova, de qualquer período.
  const [visto, setVisto] = useState<{ hoje: string; em: number } | null>(null);
  if (data && (!visto || dataUpdatedAt > visto.em)) setVisto({ hoje: data.hoje, em: dataUpdatedAt });
  const recusa = data ? null : recusaDoPeriodo(error);
  return (
    <div className={styles.tela}>
      <EscolherPeriodo periodo={periodo} onMudar={onMudar} hoje={visto?.hoje} dias={data} recusa={recusa} />
      {campos}
      {/* Uma lista menor, ou ainda carregando, não encurta a página rolada. */}
      <div ref={guardarLugarNoFim}>
        <div>
          {!recusa && (
            <Consulta key={chave} consulta={consulta} textoAntiga="Não foi possível atualizar. Os números podem estar antigos.">
              {children}
            </Consulta>
          )}
        </div>
      </div>
    </div>
  );
}

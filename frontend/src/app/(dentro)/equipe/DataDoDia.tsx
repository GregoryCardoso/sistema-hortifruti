import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { diaDaSemana } from '@/lib/datas';
import { useMemoria } from '@/lib/memoria';
import styles from './DataDoDia.module.css';

// A data escolhida em uma tela, com o nome dela na memória. Vazia é hoje.
// O campo usa o estado, que muda na hora. A memória é para quando a pessoa volta.
export function useDataDoDia(nome: string) {
  const [guardada, guardar] = useMemoria(nome, '');
  const [data, setData] = useState(guardada);
  useEffect(() => {
    guardar(data);
  }, [data, guardar]);
  return [data, setData] as const;
}

// `hoje` e o `outro` dia vêm do servidor: o relógio do celular pode estar errado.
type Props = { rotulo: string; data: string; hoje?: string; outro: { nome: string; dia?: string }; onMudar: (data: string) => void };

// Hoje ou o outro dia, os que o funcionário vê (seção 2).
export default function DataDoDia({ rotulo, data, hoje, outro, onMudar }: Props) {
  // Sem resposta ainda, os dias ficam sem a data. A escolha guardada só pode ser a do outro.
  const dia = outro.dia ?? data;
  return (
    <Selecao rotulo={rotulo} name="data" value={data === hoje ? '' : data} onChange={(event) => onMudar(event.target.value)}>
      <option value="">{hoje ? `Hoje, ${diaDaSemana(hoje)}` : 'Hoje'}</option>
      {dia && <option value={dia}>{outro.dia ? `${outro.nome}, ${diaDaSemana(outro.dia)}` : outro.nome}</option>}
    </Selecao>
  );
}

// Qualquer dia até hoje, para o admin.
export function DataAteHoje({ rotulo, data, hoje = '', onMudar }: Omit<Props, 'outro'>) {
  const campo = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.data}>
      {/* A data de hoje vira vazia: deixada aberta, a tela passa sozinha para o dia seguinte. */}
      <Campo
        ref={campo}
        rotulo={rotulo}
        name="data"
        type="date"
        max={hoje || undefined}
        value={data || hoje}
        onChange={(event) => onMudar(event.target.value === hoje ? '' : event.target.value)}
      />
      {data !== '' && data !== hoje && (
        <Button
          variant="secundaria"
          onClick={() => {
            onMudar('');
            // O botão tocado some.
            campo.current?.focus();
          }}
        >
          Voltar para hoje
        </Button>
      )}
    </div>
  );
}

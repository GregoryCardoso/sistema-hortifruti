import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { diaDaSemana } from '@/lib/datas';
import { useMemoria } from '@/lib/memoria';
import type { Papel } from '@/types/api';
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

// `dias` vêm do servidor: o relógio do celular pode estar errado.
type Props = { data: string; dias?: { hoje: string; amanha: string }; onMudar: (data: string) => void };

function DataDoAdmin({ data, dias, onMudar }: Props) {
  const campo = useRef<HTMLInputElement>(null);
  const hoje = dias?.hoje ?? '';
  return (
    <div className={styles.data}>
      {/* A data de hoje vira vazia: deixada aberta, a tela passa sozinha para o dia seguinte. */}
      <Campo ref={campo} rotulo="Data da entrega" name="data" type="date" value={data || hoje} onChange={(event) => onMudar(event.target.value === hoje ? '' : event.target.value)} />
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

function DataDoFuncionario({ data, dias, onMudar }: Props) {
  // Sem resposta ainda, os dias ficam sem a data. A escolha guardada só pode ser a de amanhã.
  const amanha = dias?.amanha ?? data;
  return (
    <Selecao rotulo="Data da entrega" name="data" value={data === dias?.hoje ? '' : data} onChange={(event) => onMudar(event.target.value)}>
      <option value="">{dias ? `Hoje, ${diaDaSemana(dias.hoje)}` : 'Hoje'}</option>
      {amanha && <option value={amanha}>{dias ? `Amanhã, ${diaDaSemana(dias.amanha)}` : 'Amanhã'}</option>}
    </Selecao>
  );
}

// O admin escolhe qualquer data. O funcionário, hoje ou amanhã (seção 2).
export default function DataDoDia({ papel, ...props }: Props & { papel: Papel }) {
  return papel === 'admin' ? <DataDoAdmin {...props} /> : <DataDoFuncionario {...props} />;
}

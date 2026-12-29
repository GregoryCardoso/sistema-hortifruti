'use client';

import { useState } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { useClientes } from '@/lib/cadastros';
import { diaDaSemana } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';
import { NOME_DO_STATUS, useNotas } from '@/lib/notas';
import { numeroDaNota } from '@/lib/pedidos';
import { verNota } from '@/lib/telas';
import type { FiltrosDasNotas, NotaDaLista } from '@/types/api';
import styles from './Notas.module.css';

const SEM_FILTRO: FiltrosDasNotas = { status: 'andamento', data: '', clienteId: '', numero: '' };
const SITUACOES = Object.entries({ andamento: 'Em andamento', ...NOME_DO_STATUS, todas: 'Todas' });

function CartaoDaNota({ nota: { id, numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias } }: { nota: NotaDaLista }) {
  const total = `${pendencias > 0 ? 'Total até agora' : 'Total'} ${reais(totalCentavos)}`;
  const etiquetas = [NOME_DO_STATUS[status]];
  // Na cancelada não há mais o que resolver.
  if (pendencias > 0 && status !== 'cancelada') etiquetas.push(pendencias === 1 ? '1 pendência' : `${pendencias} pendências`);
  return <Cartao href={verNota(id)} titulo={cliente} detalhes={[numeroDaNota(numero), `Entrega ${diaDaSemana(dataEntrega)}`, endereco, total]} etiquetas={etiquetas} />;
}

export default function ListaDeNotas() {
  // O campo usa o estado, que muda na hora. A memória é para quando a pessoa volta.
  const [guardados, guardar] = useMemoria('filtros-das-notas', SEM_FILTRO);
  const [filtros, setFiltros] = useState(guardados);
  const consulta = useNotas(filtros);
  const clientes = useClientes();
  function mudar(novo: Partial<FiltrosDasNotas>) {
    const novos = { ...filtros, ...novo };
    setFiltros(novos);
    guardar(novos);
  }
  return (
    <div className={styles.tela}>
      <div className={styles.secao}>
        <Campo
          rotulo="Número da nota"
          name="numero"
          inputMode="numeric"
          autoComplete="off"
          maxLength={15}
          dica={filtros.numero ? 'Procurando só pelo número.' : undefined}
          value={filtros.numero}
          onChange={(event) => mudar({ numero: event.target.value.replace(/\D/g, '') })}
        />
        <Selecao rotulo="Situação" name="status" value={filtros.status} onChange={(event) => mudar({ status: event.target.value as FiltrosDasNotas['status'] })}>
          {SITUACOES.map(([valor, nome]) => (
            <option key={valor} value={valor}>
              {nome}
            </option>
          ))}
        </Selecao>
        <Campo rotulo="Data da entrega" name="data" type="date" value={filtros.data} onChange={(event) => mudar({ data: event.target.value })} />
        <Selecao
          rotulo="Cliente"
          name="cliente"
          dica={clientes.error && !clientes.data ? 'Não foi possível carregar os clientes.' : undefined}
          value={filtros.clienteId}
          onChange={(event) => mudar({ clienteId: event.target.value })}
        >
          <option value="">Todos os clientes</option>
          {clientes.data?.map(({ id, nome }) => (
            <option key={id} value={id}>
              {nome}
            </option>
          ))}
        </Selecao>
      </div>
      <Consulta consulta={consulta} textoAtualizando="Procurando...">
        {({ notas, temMais }) => (
          <div className={styles.secao}>
            {notas.length === 0 ? (
              <p>Nenhuma nota encontrada.</p>
            ) : (
              <Cartoes>
                {notas.map((nota) => (
                  <CartaoDaNota key={nota.id} nota={nota} />
                ))}
              </Cartoes>
            )}
            {temMais && <p>{`Aparecem só ${notas.length} notas. Use os filtros para achar as outras.`}</p>}
          </div>
        )}
      </Consulta>
    </div>
  );
}

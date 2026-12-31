'use client';

import { useEffect, useState } from 'react';
import { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { useClientes } from '@/lib/cadastros';
import { useMemoria } from '@/lib/memoria';
import { NOME_DO_STATUS, useDataAoEmitir, useNotas, useOrigemDaNota } from '@/lib/notas';
import { verNota } from '@/lib/telas';
import type { FiltrosDasNotas } from '@/types/api';
import CartaoDaNota from './CartaoDaNota';
import styles from './Notas.module.css';

const SEM_FILTRO: FiltrosDasNotas = { status: 'todas', data: '', clienteId: '', numero: '', pagamento: '' };
const PAGAMENTOS: [FiltrosDasNotas['pagamento'], string][] = [['', 'Todos'], ['aberto', 'Em aberto'], ['pendente', 'Pendente'], ['parcial', 'Parcial'], ['pago', 'Pago']];
const SITUACOES = Object.entries({ todas: 'Todas', andamento: 'Em andamento', atrasadas: 'Atrasadas', ...NOME_DO_STATUS });

export default function ListaDeNotas() {
  // O campo usa o estado, que muda na hora. A memória é para quando a pessoa volta.
  const [guardados, guardar] = useMemoria('filtros-das-notas', SEM_FILTRO);
  const [filtros, setFiltros] = useState(guardados);
  const consulta = useNotas(filtros);
  const clientes = useClientes();
  const [, setOrigem] = useOrigemDaNota();
  const [, escolherData] = useDataAoEmitir();
  // A nota aberta daqui volta para cá, e a emissão recomeça com a data dela.
  useEffect(() => {
    setOrigem(null);
    escolherData(null);
  }, [setOrigem, escolherData]);
  function mudar(novo: Partial<FiltrosDasNotas>) {
    const novos = { ...filtros, ...novo };
    setFiltros(novos);
    guardar(novos);
  }
  // O filtro de pagamento só vale para nota entregue.
  const mudarStatus = (status: FiltrosDasNotas['status']) => mudar({ status, ...(!['todas', 'entregue'].includes(status) && { pagamento: '' }) });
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
        <Selecao rotulo="Situação" name="status" value={filtros.status} onChange={(event) => mudarStatus(event.target.value as FiltrosDasNotas['status'])}>
          {SITUACOES.map(([valor, nome]) => (
            <option key={valor} value={valor}>
              {nome}
            </option>
          ))}
        </Selecao>
        <Selecao rotulo="Pagamento" name="pagamento" value={filtros.pagamento} onChange={(event) => mudar({ pagamento: event.target.value as FiltrosDasNotas['pagamento'], ...(event.target.value && { status: 'todas' }) })}>
          {PAGAMENTOS.map(([valor, nome]) => (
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
                  <CartaoDaNota key={nota.id} nota={nota} href={verNota(nota.id)} />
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

'use client';

import { useState, type ReactNode } from 'react';
import AvisoReservado from '@/components/AvisoReservado';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import VerComoFicou from '@/components/VerComoFicou';
import Button from '@/components/ui/Button';
import Marcar from '@/components/ui/Marcar';
import { reais } from '@/lib/dinheiro';
import { useEnvio } from '@/lib/envio';
import { numeroDaNota } from '@/lib/pedidos';
import { useAReceberAoAbrir } from '@/lib/recebimentos';
import { RECEBER } from '@/lib/telas';
import type { ApiRequestError } from '@/services/api';
import type { AReceber, NotaEmAberto } from '@/types/api';
import styles from '../mais/fornecedores/Fornecedor.module.css';

const MUDOU = ['SALDO_MUDOU', 'CREDITO_MUDOU', 'SEM_CREDITO', 'NOTA_NAO_ENTREGUE', 'NOTA_NAO_ENCONTRADA'];

// O que acontece com a nota se `parte` entrar nela.
function depois(saldo: number, parte: number): string {
  if (parte === 0) return '';
  return parte === saldo ? 'Paga tudo.' : `Paga ${reais(parte)}. Falta ${reais(saldo - parte)}.`;
}

// Só a nota única vem marcada, ou a de onde a pessoa veio. A que não está mais na lista perde a marca.
export function useNotasMarcadas(notas: NotaEmAberto[], deOnde: string | null) {
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<string>>(() => new Set(notas.length === 1 ? [notas[0].id] : deOnde ? [deOnde] : []));
  return { marcadas: notas.filter(({ id }) => escolhidas.has(id)), marcar: (ids: string[]) => setEscolhidas(new Set(ids)) };
}

type Props = { notas: NotaEmAberto[]; marcadas: NotaEmAberto[]; partes: Map<string, number>; marcar: (ids: string[]) => void };

// As notas em aberto, da mais antiga para a mais nova, com a prévia de quanto vai em cada uma.
export function EscolherNotas({ notas, marcadas, partes, marcar }: Props) {
  const ids = marcadas.map(({ id }) => id);
  return (
    <fieldset className={styles.metodos}>
      <legend>Notas</legend>
      {notas.length > 1 && (
        <Button variant="secundaria" onClick={() => marcar(notas.map(({ id }) => id))}>
          Marcar todas
        </Button>
      )}
      {notas.map(({ id, numero, saldoCentavos }) => (
        <div key={id}>
          <Marcar
            rotulo={`${numeroDaNota(numero)}, ${reais(saldoCentavos)}`}
            checked={ids.includes(id)}
            onChange={(event) => marcar(event.target.checked ? [...ids, id] : ids.filter((outro) => outro !== id))}
          />
          <AvisoReservado textos={[depois(saldoCentavos, saldoCentavos - 1)]} normal={depois(saldoCentavos, partes.get(id) ?? 0)} aviso={null} />
        </div>
      ))}
    </fieldset>
  );
}

// Outra pessoa mexeu no dinheiro deste cliente: o texto e a saída, com o que já foi preenchido no lugar.
export function SeMudou({ erro, buscar }: { erro: ApiRequestError | null; buscar: () => Promise<void> }) {
  const recarga = useEnvio();
  if (!erro || !MUDOU.includes(erro.code)) return null;
  return (
    <div className={styles.secao}>
      <p role="alert">{erro.message}</p>
      <VerComoFicou recarga={{ ...recarga, enviar: async (acao) => { await recarga.enviar(acao); recarga.liberar(); } }} buscar={buscar} />
    </div>
  );
}

type DoCliente = { achar: (cliente: AReceber) => boolean; children: (cliente: AReceber, buscarDeNovo: () => Promise<void>) => ReactNode };

export function AbrirCliente({ achar, children }: DoCliente) {
  const consulta = useAReceberAoAbrir();
  const buscarDeNovo = async () => void (await consulta.refetch({ throwOnError: true }));
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(clientes) => {
        const cliente = clientes.find(achar);
        if (!cliente || cliente.notas.length === 0) return <NaoEncontrado texto="Nada para receber deste cliente." caminho={RECEBER} acao="Ver Receber" />;
        return children(cliente, buscarDeNovo);
      }}
    </Consulta>
  );
}

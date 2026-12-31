'use client';

import { useId, useState, type ReactNode, type Ref } from 'react';
import AvisoReservado from '@/components/AvisoReservado';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import VerComoFicou from '@/components/VerComoFicou';
import Button from '@/components/ui/Button';
import { ErroDoCampo } from '@/components/ui/CampoBase';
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

// O limite da API em um envio.
const MAXIMO = 100;

export const saldoMudou = (erro: ApiRequestError | null): boolean => erro !== null && MUDOU.includes(erro.code);
// O que falta nas marcas. Vazio quando está certo.
export const erroDasMarcas = (marcadas: NotaEmAberto[]): string =>
  marcadas.length === 0 ? 'Marque ao menos uma nota.' : marcadas.length > MAXIMO ? `Marque até ${MAXIMO} notas de cada vez.` : '';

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

type Props = { notas: NotaEmAberto[]; marcadas: NotaEmAberto[]; partes: Map<string, number>; marcar: (ids: string[]) => void; erro: string; ref: Ref<HTMLFieldSetElement> };

// As notas em aberto, da mais antiga para a mais nova, com a prévia de quanto vai em cada uma.
export function EscolherNotas({ notas, marcadas, partes, marcar, erro, ref }: Props) {
  const idDoErro = useId();
  const ids = marcadas.map(({ id }) => id);
  return (
    <fieldset ref={ref} tabIndex={-1} className={styles.metodos} aria-describedby={erro ? idDoErro : undefined}>
      <legend>Notas</legend>
      {erro && <ErroDoCampo id={idDoErro}>{erro}</ErroDoCampo>}
      {notas.length > 1 && (
        <Button variant="secundaria" onClick={() => marcar(notas.slice(0, MAXIMO).map(({ id }) => id))}>
          {notas.length > MAXIMO ? `Marcar as ${MAXIMO} mais antigas` : 'Marcar todas'}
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
export function SeMudou({ erro, buscar, ref }: { erro: ApiRequestError | null; buscar: () => Promise<void>; ref: Ref<HTMLDivElement> }) {
  const recarga = useEnvio();
  if (!erro || !saldoMudou(erro)) return null;
  return (
    <div ref={ref} tabIndex={-1} className={styles.secao}>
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

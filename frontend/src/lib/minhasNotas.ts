import { queryOptions, useInfiniteQuery } from '@tanstack/react-query';
import { LISTA } from '@/lib/catalogo';
import { diaDoInstante, diaEMes } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';
import { textoDoMotivo } from '@/lib/pedidos';
import { METODOS } from '@/lib/recebimentos';
import { listarMinhasNotas, verMinhaNota } from '@/services/api';
import type { PagamentoDaMinhaNota, SituacaoDaMinhaNota } from '@/types/api';

// O histórico do cliente. Nada que ele faz muda as notas: elas se atualizam ao abrir e ao voltar para o app.
const MINHAS_NOTAS = ['minhas-notas'];

// Vazio são todas.
export type FiltroDasMinhasNotas = SituacaoDaMinhaNota | '';
export const useFiltroDasMinhasNotas = () => useMemoria<FiltroDasMinhasNotas>('filtro-das-minhas-notas', '');

// Cada página começa depois da última nota já mostrada: nota nova não repete nem pula nenhuma.
export const useMinhasNotas = (situacao: FiltroDasMinhasNotas) =>
  useInfiniteQuery({
    queryKey: [...MINHAS_NOTAS, 'lista', situacao],
    queryFn: ({ pageParam, signal }) => listarMinhasNotas(situacao, pageParam, signal),
    initialPageParam: '',
    getNextPageParam: ({ notas, temMais }) => (temMais ? notas.at(-1)?.id : undefined),
    ...LISTA,
  });

export const consultaDaMinhaNota = (id: string) => queryOptions({ queryKey: [...MINHAS_NOTAS, id], queryFn: ({ signal }) => verMinhaNota(id, signal), ...LISTA });

export const NOME_DA_MINHA_NOTA: Record<SituacaoDaMinhaNota, string> = { pendente: 'Pendente', parcial: 'Parcial', pago: 'Paga' };
export const CONTROLE_INTERNO = 'Controle interno, sem valor fiscal';

const diaDe = (iso: string): string => diaEMes(diaDoInstante(iso));
// "R$ 50,00, crédito, 30/12"
export function textoDoPagamento({ valorCentavos, metodo, recebidoEm, doCredito }: PagamentoDaMinhaNota): string {
  const forma = metodo === 'pix' ? METODOS.pix : METODOS[metodo].toLowerCase();
  return `${reais(valorCentavos)}, ${doCredito ? 'crédito' : forma}, ${diaDe(recebidoEm)}`;
}
// "Estornado em 30/12. Motivo: O dinheiro não caiu."
export const textoDoEstorno = ({ em, motivo }: { em: string; motivo: string }): string => `Estornado em ${diaDe(em)}. ${textoDoMotivo(motivo)}`;

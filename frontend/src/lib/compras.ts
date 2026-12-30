import { useQuery } from '@tanstack/react-query';
import { LISTA } from '@/lib/catalogo';
import { COMPRAS } from '@/lib/coleta';
import { diaDoInstante } from '@/lib/datas';
import { subtotal } from '@/lib/quantidade';
import { ApiRequestError, verCompras } from '@/services/api';
import type { Compras, LancamentoComPreco, PrecoDaCompra } from '@/types/api';

// `dia` vazio são os sem preço, de todos os dias.
export const useCompras = (dia: string) =>
  useQuery({
    queryKey: [...COMPRAS, dia],
    queryFn: async ({ signal }) => {
      try {
        return await verCompras(dia, signal);
      } catch (err) {
        if (!(err instanceof ApiRequestError && err.code === 'DATA_INVALIDA')) throw err;
        // O relógio do aparelho está adiantado. Quem sabe que dia é hoje é o servidor: a tela vê a diferença em `data` e se corrige.
        return verCompras((await verCompras('', signal)).hoje, signal);
      }
    },
    ...LISTA,
  });

export const lancamentosDe = ({ fornecedores }: Compras): LancamentoComPreco[] => fornecedores.flatMap(({ lancamentos }) => lancamentos);

// Mudaram depois que a pessoa abriu: a lista dela precisa mostrar o que há agora.
export const mudouAntes = (err: unknown): err is ApiRequestError => err instanceof ApiRequestError && ['PRECO_JA_MUDOU', 'LANCAMENTO_ANULADO', 'LANCAMENTO_NAO_ENCONTRADO'].includes(err.code);

// Como estão agora os lançamentos enviados. O que ganhou preço já não vem entre os sem preço: é achado no dia dele. O que não volta foi anulado.
export async function comoEstao(enviados: PrecoDaCompra[], lista: Compras): Promise<Map<string, LancamentoComPreco>> {
  const achados = new Map<string, LancamentoComPreco>();
  const buscar = async (dia: string) => {
    for (const lancamento of lancamentosDe(await verCompras(dia))) achados.set(lancamento.id, lancamento);
  };
  await buscar(lista.data ?? '');
  const ids = new Set(enviados.map(({ lancamentoId }) => lancamentoId));
  const faltam = lancamentosDe(lista).filter(({ id }) => ids.has(id) && !achados.has(id));
  for (const dia of new Set(faltam.map(({ lancadoEm }) => diaDoInstante(lancadoEm)))) if (dia !== lista.data) await buscar(dia);
  return achados;
}

// A lista com o que acabou de ser salvo, sem depender da próxima busca: o sinal pode cair antes dela.
export function comSalvos(lista: Compras, enviados: PrecoDaCompra[]): Compras {
  const salvos = new Map(enviados.map(({ lancamentoId, precoCentavos }) => [lancamentoId, precoCentavos]));
  const agora = new Map<string, LancamentoComPreco>();
  // Entre os sem preço, quem ganhou preço sai.
  if (lista.data !== null) {
    for (const l of lancamentosDe(lista)) {
      const novo = salvos.get(l.id);
      if (novo === undefined) continue;
      agora.set(l.id, novo === l.precoCentavos ? l : { ...l, precoCentavos: novo, anteriorCentavos: l.precoCentavos, daEncomenda: false, totalCentavos: subtotal(l.quantidade, novo) });
    }
  }
  return trocarNaLista(lista, enviados, agora);
}

// A mesma lista, com estes lançamentos como estão agora. Nada novo entra: a pessoa está no meio dela.
export function trocarNaLista(lista: Compras, enviados: PrecoDaCompra[], agora: Map<string, LancamentoComPreco>): Compras {
  const ids = new Set(enviados.map(({ lancamentoId }) => lancamentoId));
  const fornecedores = lista.fornecedores
    .map((fornecedor) => ({ ...fornecedor, lancamentos: fornecedor.lancamentos.flatMap((l) => (ids.has(l.id) ? (agora.get(l.id) ?? []) : l)) }))
    .filter(({ lancamentos }) => lancamentos.length > 0);
  const ganharam = lancamentosDe(lista).filter((l) => ids.has(l.id) && l.precoCentavos === null && agora.get(l.id)?.precoCentavos !== null);
  return { ...lista, semPreco: lista.semPreco - ganharam.length, fornecedores };
}

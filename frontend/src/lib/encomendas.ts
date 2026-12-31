import { queryOptions, useQuery } from '@tanstack/react-query';
import { ESTOQUE, LISTA, NOTAS } from '@/lib/catalogo';
import { COLETA } from '@/lib/coleta';
import { diaDoInstante } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { mostrarQuantidade } from '@/lib/quantidade';
import { ApiRequestError, buscarEncomenda, listarEncomendas } from '@/services/api';
import type { Encomenda, SituacaoDasEncomendas } from '@/types/api';

const ENCOMENDAS = ['encomendas'];
// "A buscar", em Coleta, e "A chegar", em Somar por produto, e o estoque também mudam.
export const MUDA_COM_ENCOMENDA = [ENCOMENDAS, COLETA, [...NOTAS, 'por-produto'], ESTOQUE];

export const useEncomendas = (situacao: SituacaoDasEncomendas) =>
  useQuery({ queryKey: [...ENCOMENDAS, 'lista', situacao], queryFn: ({ signal }) => listarEncomendas(situacao, signal), ...LISTA });
export const consultaDaEncomenda = (id: string) => queryOptions({ queryKey: [...ENCOMENDAS, id], queryFn: ({ signal }) => buscarEncomenda(id, signal), ...LISTA });

export const encomendaSumiu = (erro: Error | null) => erro instanceof ApiRequestError && erro.code === 'ENCOMENDA_NAO_ENCONTRADA';
// Mudou com a tela aberta: não há mais preço nem cancelamento, e a pessoa pode ver como ficou.
export const encomendaEncerrou = (erro: Error | null) => erro instanceof ApiRequestError && ['ENCOMENDA_COMPLETA', 'ENCOMENDA_CANCELADA'].includes(erro.code);

// "10 Caixa de Tomate italiano, de João"
export const emTexto = ({ quantidade, unidade, nome, fornecedor }: Pick<Encomenda, 'quantidade' | 'unidade' | 'nome' | 'fornecedor'>): string =>
  `${mostrarQuantidade(quantidade)} ${unidade} de ${nome}, de ${fornecedor}`;
// "R$ 40,00 por Caixa"
export const precoPorUnidade = ({ precoCentavos, unidade }: Pick<Encomenda, 'precoCentavos' | 'unidade'>): string => (precoCentavos === null ? 'Sem preço' : `${reais(precoCentavos)} por ${unidade}`);

// "Hoje", "Ontem" ou "Há 3 dias". `hoje` é o do servidor.
export function haQuantosDias(iso: string, hoje: string): string {
  const dias = Math.round((Date.parse(hoje) - Date.parse(diaDoInstante(iso))) / 86_400_000);
  if (dias <= 0) return 'Hoje';
  return dias === 1 ? 'Ontem' : `Há ${dias} dias`;
}

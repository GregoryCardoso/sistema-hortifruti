import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import { FINANCEIRO, LISTA, NOTAS, SO_AO_ABRIR } from '@/lib/catalogo';
import { reais } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';
import { numeroDaNota } from '@/lib/pedidos';
import { buscarPagamento, verAReceber, verRecebidos } from '@/services/api';
import type { Metodo, NotaEmAberto, NotaPaga, SituacaoDoPagamento } from '@/types/api';

// Começam por `notas`: toda gravação que esquece as notas atualiza o que há para receber também.
export const useAReceber = () => useQuery({ queryKey: [...NOTAS, 'receber'], queryFn: ({ signal }) => verAReceber(signal), ...LISTA });
// Nos formulários, os números são os de quando a tela abriu. A API confere se ainda valem.
export const useAReceberAoAbrir = () => useQuery({ queryKey: ['receber-ao-abrir'], queryFn: ({ signal }) => verAReceber(signal), ...SO_AO_ABRIR });
// `data` vazia é hoje.
export const useRecebidos = (data: string) =>
  useQuery({ queryKey: [...NOTAS, 'recebidos', data], queryFn: ({ signal }) => verRecebidos(data, signal), placeholderData: keepPreviousData, ...LISTA });
export const consultaDoPagamento = (id: string) => queryOptions({ queryKey: [...NOTAS, 'pagamento', id], queryFn: ({ signal }) => buscarPagamento(id, signal), ...LISTA });
export const usePagamentoAoAbrir = (id: string) => useQuery({ queryKey: ['pagamento-ao-abrir', id], queryFn: ({ signal }) => buscarPagamento(id, signal), ...SO_AO_ABRIR });
export const MUDA_COM_PAGAMENTO = [NOTAS, FINANCEIRO];

// O dia aberto em Recebidos continua ao ver um pagamento e voltar. Vazio é hoje.
export const useDiaDosRecebidos = () => useMemoria('dia-dos-recebidos', '');

export const METODOS: Record<Metodo, string> = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão' };
export const NOME_DA_SITUACAO_DO_PAGAMENTO: Record<SituacaoDoPagamento, string> = { a_confirmar: 'A confirmar', pendente: 'Pendente', parcial: 'Parcial', pago: 'Pago' };
// "R$ 450,00 em dinheiro"
export const valorEm = (valorCentavos: number, metodo: Metodo): string => `${reais(valorCentavos)} em ${metodo === 'pix' ? METODOS.pix : METODOS[metodo].toLowerCase()}`;

// RN26, a mesma conta da API: da nota mais antiga para a mais nova. Só para mostrar antes. Quem grava é o servidor.
export function dividir(valorCentavos: number, notas: NotaEmAberto[]): { partes: Map<string, number>; sobraCentavos: number } {
  let resta = valorCentavos;
  const partes = new Map<string, number>();
  for (const { id, saldoCentavos } of notas) {
    const parte = Math.min(resta, saldoCentavos);
    if (parte > 0) partes.set(id, parte);
    resta -= parte;
  }
  return { partes, sobraCentavos: resta };
}

export const somar = (notas: { saldoCentavos: number }[]): number => notas.reduce((soma, { saldoCentavos }) => soma + saldoCentavos, 0);
// "Nota 0152: R$ 300,00. Nota 0160: R$ 150,00."
export const divisaoEmTexto = (notas: NotaPaga[]): string => notas.map(({ numero, valorCentavos }) => `${numeroDaNota(numero)}: ${reais(valorCentavos)}.`).join(' ');
// Se o envio que chegou primeiro pagou as mesmas notas, com os mesmos valores. A ordem não importa.
export function mesmaDivisao(a: NotaPaga[], b: NotaPaga[]): boolean {
  const chave = (notas: NotaPaga[]) => notas.map(({ numero, valorCentavos }) => `${numero}:${valorCentavos}`).sort().join();
  return chave(a) === chave(b);
}
export const quantasEmAberto = (quantas: number): string => (quantas === 1 ? '1 nota em aberto' : `${quantas} notas em aberto`);

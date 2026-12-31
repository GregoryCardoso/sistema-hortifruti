import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import { reais } from '@/lib/dinheiro';
import { recusou } from '@/lib/fila';
import { useMemoria } from '@/lib/memoria';
import { ApiRequestError, sessaoPerdida } from '@/services/api';
import type { ContaDoFornecedor, MetodoAoFornecedor, PagamentoAoFornecedor } from '@/types/api';

export const METODOS: Record<MetodoAoFornecedor, string> = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão', cheque: 'Cheque' };
// "R$ 450,00 em dinheiro"
export const valorEmMetodo = ({ valorCentavos, metodo }: Pick<PagamentoAoFornecedor, 'valorCentavos' | 'metodo'>): string =>
  `${reais(valorCentavos)} em ${metodo === 'pix' ? METODOS.pix : METODOS[metodo].toLowerCase()}`;

type Conta = Pick<ContaDoFornecedor, 'faltaPagarCentavos' | 'semPreco'>;
// Com lançamento sem preço, a conta é só "até agora". Zerada, não tem valor.
export function situacaoDaConta({ faltaPagarCentavos: falta, semPreco }: Conta): { rotulo: string; valor: string | null } {
  const nome = falta > 0 ? 'Falta pagar' : falta < 0 ? 'Adiantado' : 'Nada a pagar';
  return { rotulo: semPreco > 0 ? `${nome}, até agora` : nome, valor: falta === 0 ? null : reais(Math.abs(falta)) };
}
// "Falta pagar R$ 400,00" ou "Falta pagar, até agora, R$ 90,00"
export function contaEmTexto(conta: Conta): string {
  const { rotulo, valor } = situacaoDaConta(conta);
  if (valor === null) return rotulo;
  return `${rotulo}${conta.semPreco > 0 ? ',' : ''} ${valor}`;
}
export const textoSemPreco = (n: number): string => `${n} ${n === 1 ? 'lançamento' : 'lançamentos'} sem preço`;

export const fornecedorSumiu = (erro: Error | null) => erro instanceof ApiRequestError && erro.code === 'FORNECEDOR_NAO_ENCONTRADO';
// Sem resposta, página de Wi-Fi no lugar dela ou defeito do servidor: pode ter gravado. Só a recusa da API diz que não.
export const podeTerGravado = (err: unknown): err is ApiRequestError => err instanceof ApiRequestError && !recusou(err) && !sessaoPerdida(err);

// A resposta mais nova, de qualquer mês: os totais ficam parados enquanto outro mês não chega e nunca voltam aos de uma mais antiga.
export function useMaisNova<T>({ data, dataUpdatedAt }: Pick<UseQueryResult<T>, 'data' | 'dataUpdatedAt'>): T | undefined {
  const [vista, setVista] = useState<{ data: T; em: number } | null>(null);
  if (data !== undefined && (!vista || dataUpdatedAt > vista.em)) setVista({ data, em: dataUpdatedAt });
  return vista?.data;
}

// O mês aberto na conta de um fornecedor. Continua ao ir pagar ou estornar e voltar. Vazio é o de hoje.
const NENHUM = { fornecedor: '', mes: '' };
export function useMesDaConta(fornecedor: string): [string, (mes: string) => void] {
  const [guardado, guardar] = useMemoria('mes-da-conta', NENHUM);
  return [guardado.fornecedor === fornecedor ? guardado.mes : '', (mes) => guardar({ fornecedor, mes })];
}

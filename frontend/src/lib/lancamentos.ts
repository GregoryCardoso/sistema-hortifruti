import { queryOptions, useQuery } from '@tanstack/react-query';
import { LISTA, SO_AO_ABRIR } from '@/lib/catalogo';
import { diaMesEAno } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';
import { METODOS } from '@/lib/recebimentos';
import { ApiRequestError, buscarLancamento, listarLancamentos, verOpcoesDoFinanceiro } from '@/services/api';
import type { Lancamento, Metodo, TipoDeLancamento } from '@/types/api';

const FINANCEIRO = ['financeiro'];
// Toda consulta do financeiro começa por esta chave.
export const MUDA_COM_LANCAMENTO = [FINANCEIRO];

// `mes` vazio é o de hoje.
export const useLancamentos = (mes: string) => useQuery({ queryKey: [...FINANCEIRO, 'lancamentos', mes], queryFn: ({ signal }) => listarLancamentos(mes, signal), ...LISTA });
export const consultaDoLancamento = (id: string) => queryOptions({ queryKey: [...FINANCEIRO, 'lancamento', id], queryFn: ({ signal }) => buscarLancamento(id, signal), ...LISTA });
export const useLancamentoAoAbrir = (id: string) => useQuery({ queryKey: ['lancamento-ao-abrir', id], queryFn: ({ signal }) => buscarLancamento(id, signal), ...SO_AO_ABRIR });
export const useOpcoesDoFinanceiro = () => useQuery({ queryKey: ['opcoes-do-financeiro'], queryFn: ({ signal }) => verOpcoesDoFinanceiro(signal), ...SO_AO_ABRIR });

// O mês aberto em Lançamentos continua ao ver um e voltar. Vazio é o de hoje.
export const useMesDosLancamentos = () => useMemoria('mes-dos-lancamentos', '');

export const lancamentoSumiu = (erro: Error | null) => erro instanceof ApiRequestError && erro.code === 'LANCAMENTO_NAO_ENCONTRADO';

export const NOME_DO_TIPO: Record<TipoDeLancamento, string> = { despesa: 'Despesa', receita_avulsa: 'Outra receita', retirada: 'Retirada' };
// Para o meio de uma frase: "a despesa", "a receita" e "a retirada".
export const TIPO_NA_FRASE: Record<TipoDeLancamento, string> = { despesa: 'despesa', receita_avulsa: 'receita', retirada: 'retirada' };
export const COMO: Record<TipoDeLancamento, string> = { despesa: 'Como pagou', receita_avulsa: 'Como recebeu', retirada: 'Como retirou' };

// ", em Pix", ou nada.
export const emMetodo = (metodo: Metodo | null | undefined): string => (metodo ? `, em ${metodo === 'pix' ? METODOS.pix : METODOS[metodo].toLowerCase()}` : '');
export const pagaEm = (pagoEm: string, metodo?: Metodo | null): string => `Paga em ${diaMesEAno(pagoEm)}${emMetodo(metodo)}`;

type Gravado = Pick<Lancamento, 'tipo' | 'categoria' | 'descricao' | 'valorCentavos' | 'data' | 'pagoEm' | 'metodo' | 'socio'>;
// Tudo o que foi gravado: "Despesa de R$ 120,00, Combustível, 30/12/2026. A pagar."
export function lancamentoEmTexto({ tipo, categoria, descricao, valorCentavos, data, pagoEm, metodo, socio }: Gravado): string {
  const oQue = `${NOME_DO_TIPO[tipo]} de ${reais(valorCentavos)}, ${socio ?? categoria}, ${diaMesEAno(data)}`;
  const partes = tipo === 'despesa' ? [oQue, pagoEm ? pagaEm(pagoEm, metodo) : 'A pagar'] : [`${oQue}${emMetodo(metodo)}`];
  return [...partes, ...(descricao ? [`Descrição: ${descricao}`] : [])].map((parte) => `${parte}.`).join(' ');
}

// Como a API limpa os espaços de um texto. Só para comparar com o que ela devolve.
export const textoLimpo = (texto: string): string => texto.normalize('NFC').trim().replace(/\s+/g, ' ');

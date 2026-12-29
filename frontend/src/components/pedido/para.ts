import type { QueryKey, UseQueryOptions, UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ChaveDoRascunho } from '@/lib/aparelho';
import type { DadosDoPedido, OpcoesDoPedido, ProdutoDoCatalogo } from '@/types/api';

export type ResultadoDoCatalogo = Pick<UseQueryResult<ProdutoDoCatalogo[]>, 'data' | 'error' | 'refetch' | 'isFetching' | 'dataUpdatedAt'>;

// O que muda entre o cliente pedir para ele e a equipe pedir para um cliente. As telas de montar o pedido são as mesmas:
// a página de cada um monta este objeto, e nenhuma delas olha quem entrou.
export type Para = {
  usuarioId: string;
  // Um pedido em montagem por pessoa e por cliente. A quantidade errada, a busca e a categoria usam a mesma chave.
  chave: ChaveDoRascunho;
  telas: { catalogo: string; escrever: string; revisar: string };
  catalogo: QueryKey;
  opcoes: UseQueryOptions<OpcoesDoPedido> & { queryKey: QueryKey };
  // "Seu pedido", para dizer que ele está vazio ou continua salvo.
  sujeito: string;
  // O mesmo para quem já saiu da tela, talvez para o pedido de outro cliente.
  sujeitoDeFora: string;
  dicaDoEscrito: string;
  // A primeira data já vem escolhida.
  escolherData: boolean;
  dataAcabou: (dia: string) => string;
  semEndereco: { texto: string; saida?: ReactNode };
  antesDeEnviar?: string;
  // `opcoes` são as que estavam na tela. `destino` é aonde ir, e `aviso`, o que mostrar lá.
  // `avisoDeFora` é para quem já saiu, e `semMudancas`, para o pedido que já tinha ido antes de mudar.
  enviar: (dados: DadosDoPedido, opcoes: OpcoesDoPedido) => Promise<{ repetido: boolean; destino: string; aviso: string; avisoDeFora?: string; semMudancas?: string }>;
  lista: string;
  muda: QueryKey[];
};

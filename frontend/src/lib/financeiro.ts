import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { FINANCEIRO, LISTA } from '@/lib/catalogo';
import { diaEMes, diaMesEAno } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';
import { verFinanceiroAPagar, verFinanceiroAReceber, verResumoFinanceiro } from '@/services/api';

// `mes` vazio é o de hoje. Quem calcula os dias, os de antes e o que vale é o servidor.
export type Periodo = { tipo: 'hoje' } | { tipo: 'semana' } | { tipo: 'mes'; mes: string } | { tipo: 'datas'; inicio: string; fim: string };
export const MES_DE_HOJE: Periodo = { tipo: 'mes', mes: '' };

const MES = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;
// O endereço usa os mesmos nomes da API. Sem período, ou com um que não dá para entender, vale o `padrao` da tela, e ela diz qual é.
export function lerPeriodo(endereco: Pick<URLSearchParams, 'get' | 'has'>, padrao: Periodo = MES_DE_HOJE): Periodo {
  const tipo = endereco.get('periodo');
  if (tipo === 'hoje' || tipo === 'semana') return { tipo };
  if (endereco.has('inicio') || endereco.has('fim')) return { tipo: 'datas', inicio: endereco.get('inicio') ?? '', fim: endereco.get('fim') ?? '' };
  const mes = endereco.get('mes') ?? '';
  return MES.test(mes) ? { tipo: 'mes', mes } : padrao;
}
// Para a API, a chave da consulta e o endereço: `mes=2026-11`, `periodo=hoje` ou `inicio=...&fim=...`. Vazia é o mês de hoje.
export function buscaDoPeriodo(periodo: Periodo): string {
  if (periodo.tipo === 'datas') return new URLSearchParams({ inicio: periodo.inicio, fim: periodo.fim }).toString();
  if (periodo.tipo === 'mes') return periodo.mes && `mes=${periodo.mes}`;
  return `periodo=${periodo.tipo}`;
}
export const comPeriodo = (tela: string, busca: string): string => (busca ? `${tela}?${busca}` : tela);

// O período fica no endereço, e trocar não cria uma volta a mais no histórico. O campo usa o estado, que muda na hora.
// Usa `useSearchParams`: a página precisa de Suspense. `padrao` é o de quando o endereço não traz período.
export function usePeriodoNoEndereco(padrao: Periodo = MES_DE_HOJE): [Periodo, (novo: Periodo) => void] {
  const endereco = useSearchParams();
  const [periodo, setPeriodo] = useState(() => lerPeriodo(endereco, padrao));
  function mudar(novo: Periodo) {
    setPeriodo(novo);
    // Sem o roteador: ele buscaria a página de novo, e sem internet a tela se perderia.
    window.history.replaceState(null, '', comPeriodo(window.location.pathname, buscaDoPeriodo(novo)));
  }
  return [periodo, mudar];
}

// O período da última vez em Financeiro, como em `buscaDoPeriodo`: é para onde o "Voltar" das telas de dentro leva.
export const useUltimoPeriodo = () => useMemoria('periodo-do-financeiro', '');

// Cada período tem a própria chave: a resposta de um nunca aparece em outro, em qualquer ordem que chegue.
export const useResumo = (busca: string) => useQuery({ queryKey: [...FINANCEIRO, 'resumo', busca], queryFn: ({ signal }) => verResumoFinanceiro(busca, signal), ...LISTA });
export const useFinanceiroAReceber = () => useQuery({ queryKey: [...FINANCEIRO, 'a-receber'], queryFn: ({ signal }) => verFinanceiroAReceber(signal), ...LISTA });
export const useFinanceiroAPagar = () => useQuery({ queryKey: [...FINANCEIRO, 'a-pagar'], queryFn: ({ signal }) => verFinanceiroAPagar(signal), ...LISTA });

export type Dias = { inicio: string; fim: string };
// "De 01/11 a 30/11" ou "Em 29/12". `mostrar` põe o ano ou não.
const deAte = ({ inicio, fim }: Dias, mostrar: (dia: string) => string) => (inicio === fim ? `Em ${mostrar(inicio)}` : `De ${mostrar(inicio)} a ${mostrar(fim)}`);
export const diasComAno = (dias: Dias): string => deAte(dias, diaMesEAno);
// O ano só aparece quando não é o de hoje.
export const diasEmTexto = (dias: Dias, hoje: string): string => deAte(dias, [dias.inicio, dias.fim].every((dia) => dia.slice(0, 4) === hoje.slice(0, 4)) ? diaEMes : diaMesEAno);

// Negativo tem a palavra e o sinal de menos: "Prejuízo −R$ 300,00".
export const reaisComSinal = (centavos: number, palavra: string): string => (centavos < 0 ? `${palavra} −${reais(-centavos)}` : reais(centavos));

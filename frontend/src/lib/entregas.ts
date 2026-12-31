import { queryOptions, useQuery } from '@tanstack/react-query';
import { ESTOQUE, LISTA, NOTAS, SO_AO_ABRIR } from '@/lib/catalogo';
import { diaDaSemana } from '@/lib/datas';
import { verEntrega, verEntregas } from '@/services/api';
import type { Entregas, NotaDaLista } from '@/types/api';

// Começam por `notas`: toda gravação que esquece as notas atualiza Entregas também.
export const useEntregas = () => useQuery({ queryKey: [...NOTAS, 'entregas'], queryFn: ({ signal }) => verEntregas(signal), ...LISTA });
// Em Sair para a rota, nada se move com a tela aberta. Quem confere as marcadas é a API.
export const useParaSair = () => useQuery({ queryKey: [...NOTAS, 'para-sair'], queryFn: ({ signal }) => verEntregas(signal), ...SO_AO_ABRIR });
export const consultaDaEntrega = (id: string) => queryOptions({ queryKey: [...NOTAS, 'entrega', id], queryFn: ({ signal }) => verEntrega(id, signal), ...LISTA });

export const MUDA_COM_ENTREGA = [NOTAS, ESTOQUE];

export type GrupoDoDia = { titulo: string; notas: NotaDaLista[] };

// As de dia passado em um grupo só; depois, um por dia. Os grupos e as notas ficam na ordem em que vieram.
export function porDia(notas: NotaDaLista[], { hoje, amanha }: Pick<Entregas, 'hoje' | 'amanha'>): GrupoDoDia[] {
  const tituloDe = ({ dataEntrega: dia }: NotaDaLista) => {
    if (dia < hoje) return 'Atrasadas';
    if (dia === hoje) return `Hoje, ${diaDaSemana(dia)}`;
    return dia === amanha ? `Amanhã, ${diaDaSemana(dia)}` : diaDaSemana(dia);
  };
  const grupos = new Map<string, NotaDaLista[]>();
  for (const nota of notas) grupos.set(tituloDe(nota), [...(grupos.get(tituloDe(nota)) ?? []), nota]);
  return [...grupos].map(([titulo, doGrupo]) => ({ titulo, notas: doGrupo }));
}

// Só o endereço, e só no toque: o nome do cliente e a referência não saem daqui.
export const enderecoNoMapa = (endereco: string): string => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: endereco })}`;

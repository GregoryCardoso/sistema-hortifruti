import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ler, salvar } from '@/lib/aparelho';
import { LISTA, NOTAS } from '@/lib/catalogo';
import { lerGuardado } from '@/lib/quemEntrou';
import { verColeta } from '@/services/api';
import type { Coleta, LinhaDaColeta } from '@/types/api';

// Começa por `notas`: pedido, edição e item resolvido neste aparelho atualizam a coleta também.
export const COLETA = [...NOTAS, 'coleta'];

const textoOuNulo = (valor: unknown) => valor === null || typeof valor === 'string';
const textos = (...valores: unknown[]) => valores.every((valor) => typeof valor === 'string');
const numeros = (...valores: unknown[]) => valores.every((valor) => typeof valor === 'number');
function ehColeta(valor: unknown): valor is Coleta {
  const lista = valor as Partial<Coleta> | null;
  return (
    textos(lista?.hoje, lista?.amanha, lista?.data) &&
    numeros(lista?.atrasadas) &&
    Array.isArray(lista?.linhas) &&
    lista.linhas.every(
      (l: Partial<LinhaDaColeta> | null) =>
        textos(l?.tipo, l?.id, l?.nome, l?.unidade) && textoOuNulo(l?.conteudo) && textoOuNulo(l?.cliente) && textoOuNulo(l?.observacao) && numeros(l?.total, l?.coletado, l?.falta)
    ) &&
    Array.isArray(lista.aguardando) &&
    lista.aguardando.every((i: Partial<Coleta['aguardando'][number]> | null) => textos(i?.id, i?.nome, i?.unidade, i?.cliente) && textoOuNulo(i?.observacao) && numeros(i?.quantidade))
  );
}

// A última lista vista, de qualquer data, para abrir sem internet (seção 10).
export const coletaDoAparelho = (usuarioId: string) => ler('coleta', usuarioId, ehColeta);

// `data` vazia é hoje. A resposta anterior continua até a nova chegar, para os dias não sumirem do campo da data.
export const useColeta = (usuarioId: string, data: string) =>
  useQuery({
    queryKey: [...COLETA, usuarioId, data],
    queryFn: async ({ signal }) => {
      const lista = await verColeta(data, signal);
      // Resposta que chega depois de sair ou de trocar de conta não pode ficar no aparelho.
      if (!signal.aborted && lerGuardado()?.id === usuarioId) salvar('coleta', usuarioId, lista);
      return lista;
    },
    placeholderData: keepPreviousData,
    ...LISTA,
  });

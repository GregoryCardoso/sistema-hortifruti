import { useQuery } from '@tanstack/react-query';
import { ler, salvar } from '@/lib/aparelho';
import { lerGuardado } from '@/lib/quemEntrou';
import { listarProdutos, listarUnidades, verCatalogo } from '@/services/api';
import type { ProdutoDoCatalogo } from '@/types/api';

// Lista já vista continua na memória até fechar ou recarregar, para abrir sem internet.
export const LISTA = { gcTime: Infinity, refetchOnReconnect: true };
const PRODUTOS = ['produtos'];
const UNIDADES = ['unidades'];

export const useProdutos = () => useQuery({ queryKey: PRODUTOS, queryFn: ({ signal }) => listarProdutos(signal), ...LISTA });
export const useUnidades = () => useQuery({ queryKey: UNIDADES, queryFn: ({ signal }) => listarUnidades(signal), ...LISTA });

// O que muda ao gravar cada um. Os produtos mostram o nome das unidades.
export const MUDA_COM_PRODUTO = [PRODUTOS];
export const MUDA_COM_UNIDADE = [UNIDADES, PRODUTOS];

// Para formulário: busca sempre ao abrir e nunca com ele aberto. Voltar da câmera não pode apagar o que foi digitado.
export const SO_AO_ABRIR = { gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false };

const textoOuNulo = (valor: unknown) => valor === null || typeof valor === 'string';
function ehCatalogo(valor: unknown): valor is ProdutoDoCatalogo[] {
  return (
    Array.isArray(valor) &&
    valor.every(
      (p) =>
        typeof p?.id === 'string' && typeof p.nome === 'string' && textoOuNulo(p.categoria) && textoOuNulo(p.fotoUrl) && typeof p.disponivel === 'boolean' &&
        Array.isArray(p.unidades) &&
        p.unidades.every(
          (u: Partial<ProdutoDoCatalogo['unidades'][number]> | null) =>
            typeof u?.produtoUnidadeId === 'string' && typeof u.nome === 'string' && textoOuNulo(u.conteudo) &&
            (u.precoCentavos === null || Number.isSafeInteger(u.precoCentavos))
        )
    )
  );
}

// O catálogo de quem entrou, com os preços do cliente dele. Abre com o que está no aparelho e busca de novo.
export function useCatalogo(usuarioId: string) {
  const guardado = () => ler('catalogo', usuarioId, ehCatalogo);
  return useQuery({
    queryKey: ['catalogo', usuarioId],
    queryFn: async ({ signal }) => {
      const produtos = await verCatalogo(signal);
      // Resposta que chega depois de sair ou de trocar de conta, nesta ou em outra aba, não pode ficar no aparelho.
      if (!signal.aborted && lerGuardado()?.id === usuarioId) salvar('catalogo', usuarioId, produtos);
      return produtos;
    },
    initialData: () => guardado()?.valor,
    initialDataUpdatedAt: () => guardado()?.em,
    ...LISTA,
  });
}

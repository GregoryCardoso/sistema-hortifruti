import { queryOptions, useQuery } from '@tanstack/react-query';
import { ler, salvar } from '@/lib/aparelho';
import { diaEHora } from '@/lib/datas';
import { lerGuardado } from '@/lib/quemEntrou';
import { listarProdutos, listarUnidades, verCatalogo, verPrecos } from '@/services/api';
import type { ProdutoDoCatalogo } from '@/types/api';

// Lista já vista continua na memória até fechar ou recarregar, para abrir sem internet.
export const LISTA = { gcTime: Infinity, refetchOnReconnect: true };
const PRODUTOS = ['produtos'];
const UNIDADES = ['unidades'];
const PRECOS = ['precos'];
export const NOTAS = ['notas'];
// O que entra, sai ou é pedido muda a conta do estoque: quem grava qualquer um deles a esquece.
export const ESTOQUE = ['estoque'];
// O resumo, o que há a receber e a pagar e os lançamentos: muda com tudo que entra, sai ou é devido. Só do admin.
export const FINANCEIRO = ['financeiro'];

export const useProdutos = () => useQuery({ queryKey: PRODUTOS, queryFn: ({ signal }) => listarProdutos(signal), ...LISTA });
export const useUnidades = () => useQuery({ queryKey: UNIDADES, queryFn: ({ signal }) => listarUnidades(signal), ...LISTA });
export const usePrecos = () => useQuery({ queryKey: PRECOS, queryFn: ({ signal }) => verPrecos(signal), ...LISTA });

// RN57. Só para mostrar: a marca não muda pela tela.
export const ACEITA_QUEBRADA = 'Aceita quantidade quebrada, como 2,5.';

// O que muda ao gravar cada um. Os produtos mostram o nome das unidades, e os preços, o dos dois. O preço posto entra nas notas abertas.
export const MUDA_COM_PRECO = [PRECOS, NOTAS];
export const MUDA_COM_PRODUTO = [PRODUTOS, PRECOS];
export const MUDA_COM_UNIDADE = [UNIDADES, PRODUTOS, PRECOS];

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
            typeof u?.produtoUnidadeId === 'string' && typeof u.nome === 'string' && textoOuNulo(u.conteudo) && typeof u.aceitaFracao === 'boolean' &&
            (u.precoCentavos === null || Number.isSafeInteger(u.precoCentavos))
        )
    )
  );
}

// Na memória, com a chave do rascunho, para a busca continuar ao voltar e para o que não foi achado já ir escrito.
export const BUSCA_DO_CATALOGO = 'busca-do-catalogo';

const CATALOGO = ['catalogo'];
export const MUDA_COM_CATALOGO = [CATALOGO];

// Os avisos de quando os preços na tela ainda são de antes.
export function textosDoCatalogo(em: number) {
  const quando = diaEHora(new Date(em).toISOString());
  return {
    textoAtualizando: `Atualizando. Preços de ${quando}.`,
    textoAntiga: `Não foi possível atualizar. Este catálogo é de ${quando}. Preços podem ter mudado.`,
  };
}

// O catálogo de quem entrou, com os preços do cliente dele. Abre com o que está no aparelho e busca de novo.
export function consultaDoCatalogo(usuarioId: string) {
  const guardado = () => ler('catalogo', usuarioId, ehCatalogo);
  return queryOptions({
    queryKey: [...CATALOGO, usuarioId],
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
export const useCatalogo = (usuarioId: string) => useQuery(consultaDoCatalogo(usuarioId));

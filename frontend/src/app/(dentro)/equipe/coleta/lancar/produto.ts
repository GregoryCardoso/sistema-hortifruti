import type { LinhaDaColeta } from '@/types/api';

// O que vai ser lançado: do catálogo, ou escrito à mão.
export type Escolhido = Pick<LinhaDaColeta, 'nome' | 'unidade' | 'conteudo' | 'aceitaFracao'> & ({ produtoUnidadeId: string } | { unidadeId: string });

export function daLinha(linha: LinhaDaColeta | undefined): Escolhido | null {
  // Sem unidade, só a marcação antiga: não há como lançar mais dela.
  if (!linha?.unidadeId) return null;
  const { tipo, id, nome, unidade, conteudo, aceitaFracao, unidadeId } = linha;
  return { nome, unidade, conteudo, aceitaFracao, ...(tipo === 'produto' ? { produtoUnidadeId: id } : { unidadeId }) };
}

export const paraEnviar = (produto: Escolhido) =>
  'produtoUnidadeId' in produto ? { produtoUnidadeId: produto.produtoUnidadeId } : { nome: produto.nome, unidadeId: produto.unidadeId };

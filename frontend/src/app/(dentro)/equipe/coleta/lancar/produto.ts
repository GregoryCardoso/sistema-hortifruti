import type { LinhaDaColeta, OpcoesDaColeta } from '@/types/api';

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

// O produto que veio no endereço, de `telaDeEncomendar` ou de `telaDeContar`. O que saiu do catálogo ou da lista de unidades não é achado, e a tela abre na busca.
export function produtoDoEndereco({ produtos, unidades }: OpcoesDaColeta, busca: URLSearchParams): Escolhido | null {
  const [id, nome, unidadeId] = [busca.get('produto'), busca.get('nome'), busca.get('unidade')];
  if (id) {
    for (const produto of produtos) {
      const achada = produto.unidades.find((u) => u.produtoUnidadeId === id);
      if (achada) return { nome: produto.nome, unidade: achada.nome, conteudo: achada.conteudo, aceitaFracao: achada.aceitaFracao, produtoUnidadeId: id };
    }
    return null;
  }
  const unidade = unidades.find((u) => u.id === unidadeId);
  return nome && unidade ? { nome, unidade: unidade.nome, conteudo: null, aceitaFracao: unidade.aceitaFracao, unidadeId: unidade.id } : null;
}

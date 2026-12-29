import { juntarQuantidades } from '@/lib/quantidade';
import type { ItemDoRascunho } from '@/lib/rascunho';
import type { OpcoesDeEntrega, Pedido, ProdutoDoCatalogo } from '@/types/api';

const listar = new Intl.ListFormat('pt-BR');

// O último pedido com o catálogo de hoje: os itens que ainda podem ser pedidos, com a mesma quantidade, e o mesmo endereço, se ativo.
// O preço não vem junto: Revisar mostra sempre o do catálogo. `fora` diz o que não entrou.
export function montarRepeticao(pedido: Pedido, produtos: ProdutoDoCatalogo[], { enderecos }: OpcoesDeEntrega) {
  const doCatalogo = new Map(
    produtos.flatMap(({ nome, disponivel, unidades }) => (disponivel ? unidades.map((u) => [u.produtoUnidadeId, { nome, unidade: u.nome, aceitaFracao: u.aceitaFracao }] as const) : []))
  );
  // Um item escrito à mão e ligado depois pode ser do mesmo produto e unidade de outro. No pedido novo viram um só, somado.
  const entraram = new Map<string, ItemDoRascunho>();
  for (const { produtoUnidadeId, quantidade } of pedido.itens) {
    const atual = produtoUnidadeId && doCatalogo.get(produtoUnidadeId);
    // Removido da entrega (RN07): fica de fora.
    if (!atual || quantidade === 0) continue;
    const { aceitaFracao, ...nomes } = atual;
    const antes = entraram.get(produtoUnidadeId);
    entraram.set(produtoUnidadeId, { produtoUnidadeId, quantidade: antes ? juntarQuantidades(antes.quantidade, quantidade, aceitaFracao) : quantidade, ...nomes });
  }
  const dentro = pedido.itens.filter((item) => item.produtoUnidadeId && entraram.has(item.produtoUnidadeId)).map((item) => item.nome);
  // Com outra unidade do mesmo produto no pedido, só o nome não diria qual ficou de fora.
  const fora = pedido.itens
    .filter((item) => !item.produtoUnidadeId || !entraram.has(item.produtoUnidadeId))
    .map(({ nome, unidade }) => (dentro.includes(nome) ? `${nome} (${unidade})` : nome));
  return {
    itens: [...entraram.values()],
    // O pedido traz só a descrição. Não há dois endereços iguais no mesmo cliente (RN49).
    enderecoId: enderecos.find(({ descricao }) => descricao === pedido.endereco)?.id ?? null,
    fora: fora.length > 0 ? `Ficaram de fora: ${listar.format(new Set(fora))}.` : null,
  };
}

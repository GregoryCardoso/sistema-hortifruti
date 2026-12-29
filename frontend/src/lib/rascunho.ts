import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { apagar, ler, salvar } from '@/lib/aparelho';
import { lerGuardado } from '@/lib/quemEntrou';

// O pedido que está sendo montado. `nome` e `unidade` servem para mostrar o item que saiu do catálogo; o preço vem sempre dele.
export type ItemDoRascunho = { produtoUnidadeId: string; quantidade: number; nome: string; unidade: string };
// Escrito à mão, quando o produto não está no catálogo (RN21). `chave` só existe aqui: é o que diferencia dois com o mesmo nome.
export type ItemEscrito = {
  chave: string;
  nome: string;
  unidadeId: string;
  unidade: string;
  aceitaFracao: boolean;
  quantidade: number;
  observacao: string;
};
export type Rascunho = {
  // O mesmo em toda tentativa: é o que impede o pedido repetido quando a resposta se perde.
  id: string;
  dataEntrega: string | null;
  enderecoId: string | null;
  observacao: string;
  itens: ItemDoRascunho[];
  digitados: ItemEscrito[];
  // Já foi enviado ao menos uma vez, e mudou depois disso.
  tentado: boolean;
  mudou: boolean;
};
type Entrega = Partial<Pick<Rascunho, 'dataEntrega' | 'enderecoId' | 'observacao'>>;

const CHAVE = 'rascunho';

const texto = (valor: unknown) => typeof valor === 'string';
const certa = (quantidade: unknown) => Number.isFinite(quantidade) && (quantidade as number) > 0;
// O de uma versão antiga do app não tem `digitados`, e continua valendo.
type Guardado = Omit<Rascunho, 'digitados'> & { digitados?: ItemEscrito[] };
function ehRascunho(valor: unknown): valor is Guardado {
  const r = valor as Partial<Rascunho> | null;
  const digitados: unknown = r?.digitados ?? [];
  return (
    texto(r?.id) && (r?.dataEntrega === null || texto(r?.dataEntrega)) && (r?.enderecoId === null || texto(r?.enderecoId)) && texto(r?.observacao) &&
    typeof r?.tentado === 'boolean' && typeof r.mudou === 'boolean' && Array.isArray(r.itens) && Array.isArray(digitados) &&
    r.itens.length + digitados.length > 0 &&
    r.itens.every(
      (i: Partial<ItemDoRascunho> | null) => texto(i?.produtoUnidadeId) && texto(i?.nome) && texto(i?.unidade) && certa(i?.quantidade)
    ) &&
    digitados.every(
      (i: Partial<ItemEscrito> | null) =>
        texto(i?.chave) && texto(i?.nome) && texto(i?.unidadeId) && texto(i?.unidade) && typeof i?.aceitaFracao === 'boolean' && certa(i.quantidade) && texto(i.observacao)
    )
  );
}

// `noAparelho` é falso quando o navegador não deixou guardar. Aí vale o que está na memória, até fechar.
type Estado = { rascunho: Rascunho | null; noAparelho: boolean };
function doAparelho(usuarioId: string): Estado {
  const guardado = ler(CHAVE, usuarioId, ehRascunho)?.valor;
  return { rascunho: guardado ? { ...guardado, digitados: guardado.digitados ?? [] } : null, noAparelho: true };
}

const novoRascunho = (): Rascunho => ({
  id: crypto.randomUUID(), dataEntrega: null, enderecoId: null, observacao: '', itens: [], digitados: [], tentado: false, mudou: false,
});
// Recusas que a API só dá depois de procurar o `id` e não achar: nem esta tentativa nem uma anterior gravou.
// As outras não provam isso: resposta perdida, 5xx, sessão, e corpo inválido, que é recusado antes da procura.
const NADA_GRAVADO = [
  'ENDERECO_NAO_ENCONTRADO', 'ENDERECO_INATIVO', 'HORARIO_LIMITE', 'DATA_INVALIDA', 'QUANTIDADE_INTEIRA', 'PRODUTO_INDISPONIVEL', 'PRECO_MUDOU', 'NOTA_FECHADA',
  'UNIDADE_INDISPONIVEL',
];

const mudado = (rascunho: Rascunho): Rascunho => ({ ...rascunho, mudou: rascunho.tentado });
// Sem nenhum item, dos dois grupos, o rascunho some.
const comItens = (rascunho: Rascunho): Rascunho | null => (rascunho.itens.length + rascunho.digitados.length > 0 ? mudado(rascunho) : null);
const conteudo = ({ dataEntrega, enderecoId, observacao, itens, digitados }: Rascunho) => JSON.stringify([dataEntrega, enderecoId, observacao, itens, digitados]);

export function useRascunho(usuarioId: string) {
  const client = useQueryClient();
  const { data } = useQuery<Estado>({
    queryKey: [CHAVE, usuarioId], queryFn: skipToken, initialData: () => doAparelho(usuarioId), gcTime: Infinity, staleTime: Infinity,
  });

  // Outra aba mudou, enviou ou saiu. `key` vazio é o armazenamento todo apagado.
  useEffect(() => {
    const aoMudar = ({ key }: StorageEvent) => {
      if (key === CHAVE || key === null) client.setQueryData<Estado>([CHAVE, usuarioId], doAparelho(usuarioId));
    };
    window.addEventListener('storage', aoMudar);
    // Com a tela fechada ninguém ouviu: relê ao abrir. O que não coube no aparelho só existe na memória, e fica.
    client.setQueryData<Estado>([CHAVE, usuarioId], (atual) => (atual?.noAparelho === false ? atual : doAparelho(usuarioId)));
    return () => window.removeEventListener('storage', aoMudar);
  }, [client, usuarioId]);

  // Parte sempre do que está no aparelho, que outra aba pode ter mudado agora.
  const mudar = useCallback(
    (fn: (atual: Rascunho | null) => Rascunho | null): Rascunho | null => {
      const chave = [CHAVE, usuarioId];
      const memoria = client.getQueryData<Estado>(chave);
      const atual = memoria && !memoria.noAparelho ? memoria.rascunho : doAparelho(usuarioId).rascunho;
      const novo = fn(atual);
      let noAparelho = true;
      if (novo) {
        // Uma aba antiga não recria o rascunho de quem saiu.
        noAparelho = lerGuardado()?.id === usuarioId && salvar(CHAVE, usuarioId, novo);
      } else if (atual) {
        apagar(CHAVE);
      }
      client.setQueryData<Estado>(chave, { rascunho: novo, noAparelho });
      return novo;
    },
    [client, usuarioId]
  );

  // `quantidade` vazia tira o item.
  const definirQuantidade = useCallback(
    ({ produtoUnidadeId, nome, unidade }: Omit<ItemDoRascunho, 'quantidade'>, quantidade: number | null) => {
      mudar((atual) => {
        if (!atual && quantidade === null) return null;
        const rascunho = atual ?? novoRascunho();
        const existe = rascunho.itens.some((item) => item.produtoUnidadeId === produtoUnidadeId);
        let itens = rascunho.itens.filter((item) => quantidade !== null || item.produtoUnidadeId !== produtoUnidadeId);
        if (quantidade !== null) {
          const novo = { produtoUnidadeId, quantidade, nome, unidade };
          itens = existe ? itens.map((item) => (item.produtoUnidadeId === produtoUnidadeId ? novo : item)) : [...itens, novo];
        }
        return comItens({ ...rascunho, itens });
      });
    },
    [mudar]
  );

  const escrever = useCallback(
    (item: Omit<ItemEscrito, 'chave'>) =>
      void mudar((atual) => {
        const rascunho = atual ?? novoRascunho();
        return mudado({ ...rascunho, digitados: [...rascunho.digitados, { chave: crypto.randomUUID(), ...item }] });
      }),
    [mudar]
  );

  // Só a quantidade muda: para mudar o resto, a pessoa tira e escreve de novo. `null` tira.
  const mudarEscrito = useCallback(
    (chave: string, quantidade: number | null) =>
      void mudar(
        (atual) =>
          atual &&
          comItens({ ...atual, digitados: atual.digitados.flatMap((item) => (item.chave !== chave ? item : quantidade === null ? [] : { ...item, quantidade })) })
      ),
    [mudar]
  );

  const definirEntrega = useCallback(
    (dados: Entrega) =>
      void mudar((atual) => {
        const novo = atual && { ...atual, ...dados };
        return novo && conteudo(novo) !== conteudo(atual) ? mudado(novo) : atual;
      }),
    [mudar]
  );

  // Devolve o que deve ser enviado, já marcado: a partir daqui, a resposta pode se perder.
  const marcarTentativa = useCallback(() => mudar((atual) => atual && { ...atual, tentado: true }), [mudar]);

  // A API recusou. Se com certeza nada foi gravado, é como se não tivesse sido enviado. Se o id é de outro pedido, a próxima vai com um novo.
  const recusar = useCallback(
    (id: string, codigo: string) => {
      const trocar = codigo === 'ID_JA_USADO';
      if (!trocar && !NADA_GRAVADO.includes(codigo)) return;
      mudar((atual) => (atual?.id === id ? { ...atual, id: trocar ? crypto.randomUUID() : id, tentado: false, mudou: false } : atual));
    },
    [mudar]
  );

  // Deu certo: apaga, se ainda for o mesmo pedido. Diz se ele tinha mudado depois de enviado.
  const concluir = useCallback(
    (enviado: Rascunho): boolean => {
      let mudouDepois = false;
      mudar((atual) => {
        if (atual?.id !== enviado.id) return atual;
        mudouDepois = conteudo(atual) !== conteudo(enviado);
        return null;
      });
      return mudouDepois;
    },
    [mudar]
  );

  // "Repetir último pedido". `trocarId` é o rascunho que a pessoa viu e aceitou trocar, ou `null` se não havia nenhum.
  // Se outra aba montou outro nesse meio-tempo, ele fica, e a resposta é `false`: a pessoa ainda não decidiu sobre ele.
  const repetir = useCallback(
    ({ enderecoId, itens }: Pick<Rascunho, 'enderecoId' | 'itens'>, trocarId: string | null): boolean => {
      const novo = { ...novoRascunho(), enderecoId, itens };
      return mudar((atual) => (atual && atual.id !== trocarId ? atual : novo)) === novo;
    },
    [mudar]
  );

  return { ...data, repetir, definirQuantidade, escrever, mudarEscrito, definirEntrega, marcarTentativa, recusar, concluir };
}

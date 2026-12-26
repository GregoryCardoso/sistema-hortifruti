'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { PRODUTOS } from '@/lib/telas';
import { ApiRequestError, buscarProduto, listarProdutos, listarUnidades } from '@/services/api';
import FormularioDoProduto from './FormularioDoProduto';

// Busca o que o formulário precisa. `id` nulo é um produto novo.
export default function AbrirFormulario({ id }: { id: string | null }) {
  const router = useRouter();
  const consulta = useQuery({
    queryKey: ['formulario-do-produto', id],
    queryFn: async ({ signal }) => {
      const [produto, unidades, produtos] = await Promise.all([
        id === null ? null : buscarProduto(id, signal),
        listarUnidades(signal),
        listarProdutos(signal),
      ]);
      const categorias = [...new Set(produtos.flatMap(({ categoria }) => categoria ?? []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      return { produto, unidades, categorias };
    },
    ...SO_AO_ABRIR,
  });

  if (consulta.error instanceof ApiRequestError && consulta.error.code === 'PRODUTO_NAO_ENCONTRADO') {
    return <NaoEncontrado texto="Produto não encontrado." caminho={PRODUTOS} acao="Ver produtos" />;
  }
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(dados) => (
        // A chave recomeça o formulário quando "Ver como ficou" traz o produto de novo.
        <FormularioDoProduto
          key={consulta.dataUpdatedAt}
          {...dados}
          onVerComoFicou={async (salvoId) => {
            if (salvoId === id) await consulta.refetch({ throwOnError: true });
            // Criado nesta mesma tela, com a foto por enviar.
            else router.replace(`${PRODUTOS}editar/?id=${salvoId}`);
          }}
        />
      )}
    </Consulta>
  );
}

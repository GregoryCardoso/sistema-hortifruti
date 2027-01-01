'use client';

import { useSearchParams } from 'next/navigation';
import { NaoEncontrado } from '@/components/Consulta';
import { useAdicionarNaCorrecao } from '@/lib/pedra';
import { telaDeCorrigirVenda, VENDAS_DA_PEDRA } from '@/lib/telas';
import EscolherParaAVenda from '../../EscolherParaAVenda';

// Adicionar produto dentro de Corrigir: entra na correção, e não na venda em andamento.
export default function ProdutoDaCorrecao() {
  const busca = useSearchParams();
  const id = busca.get('venda');
  const adicionar = useAdicionarNaCorrecao(id);
  const volta = id ? telaDeCorrigirVenda(id, busca.get('data') ?? '') : VENDAS_DA_PEDRA;
  if (!adicionar) return <NaoEncontrado texto="Abra a correção de novo para adicionar o produto." caminho={volta} acao={id ? 'Voltar à correção' : 'Ver vendas do dia'} />;
  return <EscolherParaAVenda volta={volta} onAdicionar={adicionar} />;
}

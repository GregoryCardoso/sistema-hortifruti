import type { Para } from '@/components/pedido/para';
import { MUDA_COM_CATALOGO } from '@/lib/catalogo';
import { diaEMes } from '@/lib/datas';
import { consultaDasOpcoes, MUDA_COM_PEDIDO } from '@/lib/pedidos';
import { CATALOGO, ESCREVER_ITEM, PEDIDOS, REVISAR, verPedido } from '@/lib/telas';
import { criarPedido } from '@/services/api';

// O cliente pedindo para ele mesmo.
export const paraMim = (usuarioId: string): Para => ({
  usuarioId,
  chave: 'rascunho',
  telas: { catalogo: CATALOGO, escrever: ESCREVER_ITEM, revisar: REVISAR },
  catalogo: MUDA_COM_CATALOGO[0],
  opcoes: consultaDasOpcoes,
  sujeito: 'Seu pedido',
  sujeitoDeFora: 'Seu pedido',
  dicaDoEscrito: 'Vamos conferir se temos. A resposta aparece no seu pedido.',
  escolherData: true,
  dataAcabou: (dia) => `O horário para ${diaEMes(dia)} acabou.`,
  semEndereco: { texto: 'Você ainda não tem endereço cadastrado. Peça para cadastrarem.' },
  enviar: async (dados) => {
    const { pedido, repetido } = await criarPedido(dados);
    return { repetido, destino: verPedido(pedido.id), aviso: 'Pedido enviado.' };
  },
  lista: PEDIDOS,
  muda: MUDA_COM_PEDIDO,
});

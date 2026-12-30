'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import type { Para, ResultadoDoCatalogo } from '@/components/pedido/para';
import { diaDaSemana, diaEMes } from '@/lib/datas';
import { presoEmCima } from '@/lib/margemDoFoco';
import { TODOS_OS_PEDIDOS, useFiltrosDosPedidos } from '@/lib/notas';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota } from '@/lib/pedidos';
import { consultaDasOpcoesDe, consultaDoCatalogoDe } from '@/lib/pedirPara';
import { useQuemEntrou } from '@/lib/sessao';
import { PEDIR_PARA, telaDeEscreverPara, telaDePedirPara, telaDeRevisarPara, telaInicial, verCliente } from '@/lib/telas';
import { ApiRequestError, criarPedidoPara } from '@/services/api';
import type { CatalogoDoCliente, OpcoesDoPedido, PedidoDaEquipe, Usuario } from '@/types/api';
import { SECUNDARIA } from '../../notas/PartesDaNota';
import styles from './CriarPedido.module.css';

// O funcionário só vê as notas de hoje e de amanhã. As duas primeiras datas são essas, do servidor.
function textoDoAviso({ notaNumero, dataEntrega, reabriu }: PedidoDaEquipe, { datas }: OpcoesDoPedido, veTudo: boolean): string {
  const nota = numeroDaNota(notaNumero).toLowerCase();
  const longe = !veTudo && dataEntrega > datas[1].data;
  const depois = longe ? ' Ela aparece aqui na véspera.' : '';
  if (reabriu) return `Pedido criado. A ${nota} estava confirmada e voltou para aberta.${depois}`;
  return `Pedido criado na ${nota}${longe ? `, para ${diaDaSemana(dataEntrega)}` : ''}.${depois}`;
}

// A equipe pedindo para um cliente. O que muda para o admin é só para onde ir: quem confere as permissões é a API.
function paraCliente({ id: usuarioId, papel }: Usuario, clienteId: string, nome: string, aoCriar: () => void): Para {
  const sujeitoDeFora = `O pedido para ${nome}`;
  const admin = papel === 'admin';
  // Pedidos do admin, Hoje do funcionário.
  const inicio = telaInicial(papel);
  const [catalogo, opcoes] = [consultaDoCatalogoDe(clienteId), consultaDasOpcoesDe(clienteId)];
  return {
    usuarioId,
    chave: `rascunho:${clienteId}`,
    telas: { catalogo: telaDePedirPara(clienteId), escrever: telaDeEscreverPara(clienteId), revisar: telaDeRevisarPara(clienteId) },
    catalogo: catalogo.queryKey,
    opcoes,
    sujeito: 'O pedido',
    sujeitoDeFora,
    dicaDoEscrito: 'O item fica aguardando o admin conferir, antes de confirmar a nota.',
    escolherData: false,
    dataAcabou: (dia) => `O dia ${diaEMes(dia)} já passou. Escolha outra data.`,
    semEndereco: {
      texto: 'Este cliente não tem endereço ativo.',
      saida: admin && (
        <Link href={verCliente(clienteId)} prefetch={false} className={SECUNDARIA}>
          Ver cliente
        </Link>
      ),
    },
    antesDeEnviar: admin ? undefined : 'Depois de enviar, só o admin pode mudar.',
    enviar: async (dados, vistas) => {
      const criado = await criarPedidoPara(clienteId, dados);
      aoCriar();
      const nota = numeroDaNota(criado.notaNumero).toLowerCase();
      return {
        repetido: criado.repetido,
        destino: inicio,
        aviso: textoDoAviso(criado, vistas, admin),
        avisoDeFora: criado.reabriu ? `${sujeitoDeFora} foi enviado. A ${nota} estava confirmada e voltou para aberta.` : undefined,
        // O funcionário pode ainda não ver a nota, e não muda o pedido.
        semMudancas: `${sujeitoDeFora} já tinha sido enviado, sem as últimas mudanças. ${admin ? 'Confira' : 'Peça ao admin para conferir'} a ${nota}.`,
      };
    },
    lista: inicio,
    muda: MUDA_COM_ITEM_RESOLVIDO,
  };
}

const SEM_CLIENTE = ['CLIENTE_NAO_ENCONTRADO', 'CLIENTE_INATIVO'];
const ClienteNaoServe = ({ texto = 'Cliente não encontrado.' }: { texto?: string }) => (
  <NaoEncontrado texto={texto} caminho={PEDIR_PARA} acao="Escolher outro cliente" />
);

const soProdutos = ({ produtos }: CatalogoDoCliente) => produtos;
const soNome = ({ cliente }: CatalogoDoCliente) => cliente.nome;

type Tela = (para: Para, consulta: ResultadoDoCatalogo) => ReactNode;

function Aberto({ usuario, clienteId, children }: { usuario: Usuario; clienteId: string; children: Tela }) {
  const nome = useQuery({ ...consultaDoCatalogoDe(clienteId), select: soNome });
  const produtos = useQuery({ ...consultaDoCatalogoDe(clienteId), select: soProdutos });
  const [, filtrarPedidos] = useFiltrosDosPedidos();
  // Um filtro antigo em Pedidos esconderia o pedido que acabou de ser criado.
  const aoCriar = () => filtrarPedidos(TODOS_OS_PEDIDOS);
  const { error } = nome;
  if (error instanceof ApiRequestError && SEM_CLIENTE.includes(error.code)) return <ClienteNaoServe texto={error.message} />;
  // Sem saber de quem é o pedido, nada pode ser montado. Depois, quem avisa que não atualizou é cada tela.
  return (
    <Consulta consulta={nome} avisarAntiga={false}>
      {(deQuem) => (
        <>
          <p ref={presoEmCima} className={styles.para}>{`Pedido para ${deQuem}`}</p>
          {children(paraCliente(usuario, clienteId, deQuem, aoCriar), produtos)}
        </>
      )}
    </Consulta>
  );
}

// `campo` é o nome do id do cliente no endereço da tela.
export default function PedidoPara({ campo, children }: { campo: 'id' | 'cliente'; children: Tela }) {
  const { usuario } = useQuemEntrou();
  const clienteId = useSearchParams().get(campo);
  if (!clienteId) return <ClienteNaoServe />;
  return usuario ? (
    <Aberto key={`${usuario.id} ${clienteId}`} usuario={usuario} clienteId={clienteId}>
      {children}
    </Aberto>
  ) : null;
}

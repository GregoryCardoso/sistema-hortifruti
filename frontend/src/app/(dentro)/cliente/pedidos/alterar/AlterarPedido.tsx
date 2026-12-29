'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Cartoes } from '@/components/Cartao';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import ItemComQuantidade from '@/components/pedido/ItemComQuantidade';
import { irParaQuantidadeErrada } from '@/components/Quantidade';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { useEnvio, useGravacao } from '@/lib/envio';
import { mudaveis, MUDA_COM_PEDIDO, somar, temOQueAlterar, textosDoTotal } from '@/lib/pedidos';
import { verPedido } from '@/lib/telas';
import { alterarPedido, buscarPedido } from '@/services/api';
import type { Pedido } from '@/types/api';
import styles from '../Pedidos.module.css';
import { PedidoNaoEncontrado, pedidoSumiu } from '../PedidoNaoEncontrado';

// RN04. Quem recusa o aumento é a API.
const JA_AJUSTADO = 'Já ajustado por nós. Dá para diminuir ou tirar.';

function FormularioDoPedido({ pedido, verComoFicou }: { pedido: Pedido; verComoFicou: () => Promise<void> }) {
  const { enviando, erro, gravar } = useGravacao({ lista: verPedido(pedido.id), muda: MUDA_COM_PEDIDO });
  const recarga = useEnvio();
  const [itens, setItens] = useState(() => mudaveis(pedido.itens));
  const [observacao, setObservacao] = useState(pedido.observacao ?? '');
  const campoObservacao = useRef<HTMLInputElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'observacao') campoObservacao.current?.focus();
  }, [erro]);

  function mudar(id: string, quantidade: number | null) {
    setItens((atuais) => atuais.flatMap((item) => (item.id !== id ? item : quantidade === null ? [] : { ...item, quantidade })));
    // O botão tocado some com o item.
    if (quantidade === null) titulo.current?.focus({ preventScroll: true });
  }

  function aoEnviar() {
    if (irParaQuantidadeErrada()) return;
    recarga.limparErro();
    const dados = { versao: pedido.versao, observacao, itens: itens.map(({ id, quantidade }) => ({ id, quantidade })) };
    void gravar({ acao: () => alterarPedido(pedido.id, dados), aviso: 'Pedido salvo.', sujeito: 'O pedido', feito: 'salvo' });
  }

  return (
    <Formulario
      erro={erro && erro.field !== 'observacao' ? erro.message : undefined}
      saida={erro?.code === 'PEDIDO_MUDOU' && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
      botao="Salvar"
      enviando={enviando}
      esperando={recarga.enviando}
      onEnviar={aoEnviar}
    >
      <p>Para acrescentar produtos ou mudar data e endereço, faça outro pedido. Na mesma data e endereço, ele vai junto.</p>
      <section className={styles.secao}>
        <h2 ref={titulo} tabIndex={-1} className={styles.titulo}>
          Itens
        </h2>
        {itens.length === 0 && <p>Nenhum item.</p>}
        <Cartoes>
          {itens.map(({ id, nome, unidade, conteudo, quantidade, precoCentavos, aceitaFracao, observacao: doItem, editado }) => {
            // A quantidade gravada é sempre aceita, também a quebrada em unidade que não aceita mais. Se mudar, a API confere.
            const jaQuebrada = !Number.isInteger(pedido.itens.find((item) => item.id === id)!.quantidade);
            return (
              <ItemComQuantidade
                key={id}
                {...{ nome, unidade, conteudo, quantidade }}
                marcas={editado ? [JA_AJUSTADO] : []}
                observacao={doItem}
                preco={{ centavos: precoCentavos, aceitaFracao: aceitaFracao || jaQuebrada }}
                onMudar={(nova) => mudar(id, nova)}
              />
            );
          })}
        </Cartoes>
      </section>
      <Campo
        ref={campoObservacao}
        rotulo="Observação (opcional)"
        name="observacao"
        autoComplete="off"
        maxLength={200}
        value={observacao}
        onChange={(event) => setObservacao(event.target.value)}
        erro={erro?.field === 'observacao' ? erro.message : undefined}
      />
      {itens.length > 0 && (
        <div className={styles.total}>
          {textosDoTotal(somar(itens)).map((texto) => (
            <p key={texto}>{texto}</p>
          ))}
        </div>
      )}
    </Formulario>
  );
}

function Aberto({ id }: { id: string }) {
  const consulta = useQuery({ queryKey: ['formulario-do-pedido', id], queryFn: ({ signal }) => buscarPedido(id, signal), ...SO_AO_ABRIR });
  if (pedidoSumiu(consulta.error)) return <PedidoNaoEncontrado />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(pedido) =>
        pedido.podeAlterar && temOQueAlterar(pedido.itens) ? (
          // A chave recomeça o formulário quando "Ver como ficou" traz o pedido de novo.
          <FormularioDoPedido
            key={consulta.dataUpdatedAt}
            pedido={pedido}
            verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))}
          />
        ) : (
          <NaoEncontrado texto="Este pedido não pode mais ser mudado." caminho={verPedido(id)} acao="Ver pedido" />
        )
      }
    </Consulta>
  );
}

export default function AlterarPedido() {
  const id = useSearchParams().get('pedido');
  return id ? <Aberto key={id} id={id} /> : <PedidoNaoEncontrado />;
}

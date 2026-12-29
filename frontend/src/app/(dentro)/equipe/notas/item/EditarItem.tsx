'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Quantidade, { irParaQuantidadeErrada } from '@/components/Quantidade';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { lerPreco, mostrarPreco, reais } from '@/lib/dinheiro';
import { useEnvio, useGravacao } from '@/lib/envio';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota } from '@/lib/pedidos';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
import { verNota } from '@/lib/telas';
import { buscarNota, editarItemDaNota } from '@/services/api';
import type { ItemDoPedido, NotaDoAdmin } from '@/types/api';
import { NotaNaoEncontrada, notaSumiu } from '../NotaNaoEncontrada';
import styles from '../Notas.module.css';

const DO_CAMPO = ['precoCentavos', 'motivo'];

// O motivo fica com quem chama: "Ver como ficou" recomeça o formulário e não pode apagá-lo.
type Props = { nota: NotaDoAdmin; item: ItemDoPedido; motivo: string; setMotivo: (texto: string) => void; verComoFicou: () => Promise<void> };

function FormularioDoItem({ nota, item, motivo, setMotivo, verComoFicou }: Props) {
  const { id, nome, unidade, conteudo, quantidadePedida, precoCentavos } = item;
  const [quantidade, setQuantidade] = useState(item.quantidade);
  const [preco, setPreco] = useState(precoCentavos === null ? '' : mostrarPreco(precoCentavos));
  const [conferiu, setConferiu] = useState(false);
  // Remover esquece o que estava errado no campo.
  const [remocoes, setRemocoes] = useState(0);
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verNota(nota.id), muda: MUDA_COM_ITEM_RESOLVIDO });
  const recarga = useEnvio();
  const campoPreco = useRef<HTMLInputElement>(null);
  const campoMotivo = useRef<HTMLInputElement>(null);
  const aviso = useRef<HTMLDivElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'precoCentavos') campoPreco.current?.focus();
    if (erro?.field === 'motivo') campoMotivo.current?.focus();
  }, [erro]);

  // Vazio só se não havia preço: ele nunca volta a ser vazio.
  const lido = preco.trim() === '' && precoCentavos === null ? null : lerPreco(preco);
  const centavos = lido && 'centavos' in lido ? lido.centavos : null;
  const erroDoPreco = lido && 'erro' in lido ? lido.erro : undefined;
  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);

  function remover() {
    setQuantidade(0);
    setRemocoes((n) => n + 1);
    // O botão tocado some.
    aviso.current?.focus();
  }

  function aoSalvar() {
    if (irParaQuantidadeErrada()) return;
    setConferiu(true);
    if (erroDoPreco) return campoPreco.current?.focus();
    recarga.limparErro();
    const dados = {
      quantidade, quantidadeVista: item.quantidade, motivo,
      ...(centavos !== null && { precoCentavos: centavos }), ...(precoCentavos !== null && { precoVistoCentavos: precoCentavos }),
    };
    void gravar({ acao: () => editarItemDaNota(id, dados), aviso: 'Item salvo.', sujeito: `O item ${nome}`, feito: 'salvo' });
  }

  return (
    <Formulario
      erro={erro && !DO_CAMPO.includes(erro.field ?? '') ? erro.message : undefined}
      saida={erro?.code === 'ITEM_MUDOU' && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
      botao="Salvar"
      enviando={enviando}
      esperando={recarga.enviando}
      onEnviar={aoSalvar}
    >
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{nome}</h2>
        <p>{conteudo ? `${unidade} (${conteudo})` : unidade}</p>
        <p>{`Pedido: ${mostrarQuantidade(quantidadePedida)}`}</p>
        <p>{nota.cliente}</p>
        <p>{numeroDaNota(nota.numero)}</p>
      </div>
      <div className={styles.secao}>
        <p className={styles.nome}>Quantidade</p>
        {/* A quebrada que já está gravada continua valendo. Se mudar, a API confere. */}
        <Quantidade
          key={remocoes}
          nome={`${nome}, ${unidade}`}
          aceitaFracao={item.aceitaFracao || !Number.isInteger(item.quantidade)}
          valor={quantidade === 0 ? undefined : quantidade}
          onMudar={(nova) => {
            setQuantidade(nova ?? 0);
            limparErro();
          }}
        />
        <div ref={aviso} role="status" tabIndex={-1}>
          {quantidade === 0 && <p>{item.quantidade === 0 ? 'Este item está removido.' : 'Este item vai sair da entrega e aparecer como removido.'}</p>}
        </div>
        {quantidade > 0 && (
          <Button variant="secundaria" onClick={remover}>
            Remover item
          </Button>
        )}
      </div>
      <Campo
        ref={campoPreco}
        rotulo={`Preço de 1 ${unidade}, em R$`}
        name="preco"
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        value={preco}
        onChange={(event) => {
          setPreco(event.target.value);
          setConferiu(false);
          limparErro();
        }}
        onBlur={() => centavos !== null && setPreco(mostrarPreco(centavos))}
        erro={erroDe('precoCentavos') ?? (conferiu ? erroDoPreco : undefined)}
      />
      {/* Sempre no lugar: sumir ao digitar empurraria o resto. */}
      <p className={styles.nome}>{centavos === null ? 'Total do item: sem preço' : `Total do item: ${reais(subtotal(quantidade, centavos))}`}</p>
      <Campo
        ref={campoMotivo}
        rotulo="Motivo"
        name="motivo"
        autoComplete="off"
        maxLength={200}
        dica="O cliente vai ver este texto."
        value={motivo}
        onChange={(event) => setMotivo(event.target.value)}
        erro={erroDe('motivo')}
      />
    </Formulario>
  );
}

function Aberto({ notaId, itemId }: { notaId: string; itemId: string }) {
  const [motivo, setMotivo] = useState('');
  const consulta = useQuery({ queryKey: ['formulario-da-nota', notaId], queryFn: ({ signal }) => buscarNota(notaId, signal), ...SO_AO_ABRIR });
  if (notaSumiu(consulta.error)) return <NotaNaoEncontrada />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(nota) => {
        const item = nota.status !== 'cancelada' && nota.pedidos.filter((p) => p.status === 'enviado').flatMap((p) => p.itens).find((i) => i.id === itemId && i.situacao === 'ok');
        return item ? (
          <FormularioDoItem
            key={consulta.dataUpdatedAt}
            {...{ nota, item, motivo, setMotivo }}
            verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))}
          />
        ) : (
          <NaoEncontrado texto="Este item não pode ser mudado." caminho={verNota(notaId)} acao="Ver nota" />
        );
      }}
    </Consulta>
  );
}

export default function EditarItem() {
  const endereco = useSearchParams();
  const [notaId, itemId] = [endereco.get('nota'), endereco.get('id')];
  return notaId && itemId ? <Aberto key={itemId} {...{ notaId, itemId }} /> : <NotaNaoEncontrada />;
}

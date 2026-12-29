'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Confirmacao from '@/components/Confirmacao';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { diaEHora } from '@/lib/datas';
import { useEnvio, useGravacao } from '@/lib/envio';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota } from '@/lib/pedidos';
import { verNota } from '@/lib/telas';
import { alterarPedidoDaNota, buscarNota, cancelarPedidoDaNota } from '@/services/api';
import type { NotaDoAdmin, PedidoDaNota } from '@/types/api';
import { NotaNaoEncontrada, notaSumiu } from '../NotaNaoEncontrada';
import styles from '../Notas.module.css';

// O motivo fica com quem chama: "Ver como ficou" recomeça a tela e não pode apagá-lo.
type Props = { nota: NotaDoAdmin; pedido: PedidoDaNota; motivo: string; setMotivo: (texto: string) => void; verComoFicou: () => Promise<void> };

// Fora do formulário: um Enter no motivo não pode salvar a observação.
// A nota não é buscada de novo com a tela aberta: a versão que vai é a do pedido que o admin viu ao abrir a pergunta.
function CancelarPedido({ nota, pedido, motivo, setMotivo, verComoFicou, recarga, travado }: Props & { recarga: ReturnType<typeof useEnvio>; travado: boolean }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verNota(nota.id), muda: MUDA_COM_ITEM_RESOLVIDO });
  const [semMotivo, setSemMotivo] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const id = useId();
  const unico = nota.pedidos.filter((p) => p.status === 'enviado').length === 1;

  function aoAbrir() {
    limparErro();
    recarga.limparErro();
    const falta = motivo.trim() === '';
    setSemMotivo(falta);
    if (falta) campo.current?.focus();
    return !falta;
  }

  return (
    <section aria-labelledby={id} className={styles.secao} inert={travado}>
      <h2 id={id} className={styles.titulo}>
        Cancelar pedido
      </h2>
      <Campo
        ref={campo}
        rotulo="Motivo"
        name="motivo"
        autoComplete="off"
        maxLength={200}
        dica="O cliente vai ver este texto."
        value={motivo}
        onChange={(event) => setMotivo(event.target.value)}
        erro={semMotivo && motivo.trim() === '' ? 'Preencha este campo.' : undefined}
      />
      {/* A pergunta mostra a mensagem enquanto está aberta. Depois de fechada, ela explica o botão. */}
      {erro?.code === 'PEDIDO_MUDOU' && (
        <>
          <p>{erro.message}</p>
          <VerComoFicou recarga={recarga} buscar={verComoFicou} />
        </>
      )}
      <Confirmacao
        gatilho="Cancelar pedido"
        pergunta="Cancelar este pedido?"
        explicacao={`${unico ? 'É o único pedido: a nota também será cancelada.' : 'Os outros pedidos desta nota continuam.'} Não dá para desfazer.`}
        acao="Sim, cancelar"
        enviando={enviando}
        erro={erro?.message}
        onAbrir={aoAbrir}
        onConfirmar={() => gravar({ acao: () => cancelarPedidoDaNota(pedido.id, { versao: pedido.versao, motivo }), aviso: 'Pedido cancelado.', sujeito: 'O pedido', feito: 'cancelado' })}
      />
    </section>
  );
}

function FormularioDoPedido(props: Props) {
  const { nota, pedido, verComoFicou } = props;
  const { enviando, erro, gravar } = useGravacao({ lista: verNota(nota.id), muda: MUDA_COM_ITEM_RESOLVIDO });
  const recarga = useEnvio();
  const [observacao, setObservacao] = useState(pedido.observacao ?? '');
  const campo = useRef<HTMLInputElement>(null);
  const doCampo = erro?.field === 'observacao' ? erro.message : undefined;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'observacao') campo.current?.focus();
  }, [erro]);

  function aoSalvar() {
    recarga.limparErro();
    void gravar({ acao: () => alterarPedidoDaNota(pedido.id, { versao: pedido.versao, observacao }), aviso: 'Pedido salvo.', sujeito: 'O pedido', feito: 'salvo' });
  }

  return (
    <div className={styles.tela}>
      <Formulario
        erro={erro && !doCampo ? erro.message : undefined}
        saida={erro?.code === 'PEDIDO_MUDOU' && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
        botao="Salvar"
        enviando={enviando}
        esperando={recarga.enviando}
        onEnviar={aoSalvar}
      >
        <div className={styles.dados}>
          <h2 className={styles.titulo}>{nota.cliente}</h2>
          <p>{numeroDaNota(nota.numero)}</p>
          <p>{`Pedido de ${diaEHora(pedido.criadoEm)}, por ${pedido.criadoPor}`}</p>
        </div>
        <Campo
          ref={campo}
          rotulo="Observação (opcional)"
          name="observacao"
          autoComplete="off"
          maxLength={200}
          value={observacao}
          onChange={(event) => setObservacao(event.target.value)}
          erro={doCampo}
        />
      </Formulario>
      <CancelarPedido {...props} recarga={recarga} travado={enviando} />
    </div>
  );
}

function Aberto({ notaId, pedidoId }: { notaId: string; pedidoId: string }) {
  const [motivo, setMotivo] = useState('');
  const consulta = useQuery({ queryKey: ['formulario-da-nota', notaId], queryFn: ({ signal }) => buscarNota(notaId, signal), ...SO_AO_ABRIR });
  if (notaSumiu(consulta.error)) return <NotaNaoEncontrada />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(nota) => {
        const pedido = nota.status === 'aberta' && nota.pedidos.find((p) => p.id === pedidoId && p.status === 'enviado');
        return pedido ? (
          // A chave recomeça o formulário quando "Ver como ficou" traz o pedido de novo.
          <FormularioDoPedido key={consulta.dataUpdatedAt} {...{ nota, pedido, motivo, setMotivo }} verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))} />
        ) : (
          <NaoEncontrado texto="Este pedido não pode ser mudado." caminho={verNota(notaId)} acao="Ver nota" />
        );
      }}
    </Consulta>
  );
}

export default function MudarPedido() {
  const endereco = useSearchParams();
  const [notaId, pedidoId] = [endereco.get('nota'), endereco.get('id')];
  return notaId && pedidoId ? <Aberto key={pedidoId} {...{ notaId, pedidoId }} /> : <NotaNaoEncontrada />;
}

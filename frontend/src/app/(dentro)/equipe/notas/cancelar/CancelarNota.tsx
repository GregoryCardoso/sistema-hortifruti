'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { diaDaSemana } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useEnvio, useGravacao } from '@/lib/envio';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota } from '@/lib/pedidos';
import { verNota } from '@/lib/telas';
import { buscarNota, cancelarNota } from '@/services/api';
import type { NotaDoAdmin } from '@/types/api';
import { NotaNaoEncontrada, notaSumiu } from '../NotaNaoEncontrada';
import styles from '../Notas.module.css';

// O motivo fica com quem chama: "Ver como ficou" recomeça o formulário e não pode apagá-lo.
type Props = { nota: NotaDoAdmin; motivo: string; setMotivo: (texto: string) => void; verComoFicou: () => Promise<void> };

function FormularioDeCancelar({ nota: { id, numero, cliente, dataEntrega, totalCentavos, pendencias, marca }, motivo, setMotivo, verComoFicou }: Props) {
  const { enviando, erro, gravar } = useGravacao({ lista: verNota(id), muda: MUDA_COM_ITEM_RESOLVIDO });
  const recarga = useEnvio();
  const campo = useRef<HTMLInputElement>(null);
  const doCampo = erro?.field === 'motivo' ? erro.message : undefined;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'motivo') campo.current?.focus();
  }, [erro]);

  function aoEnviar() {
    recarga.limparErro();
    void gravar({ acao: () => cancelarNota(id, { marca, motivo }), aviso: 'Nota cancelada.', sujeito: `A ${numeroDaNota(numero)}`, feito: 'cancelada' });
  }

  return (
    <Formulario
      erro={erro && !doCampo ? erro.message : undefined}
      saida={erro?.code === 'NOTA_MUDOU' && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
      botao="Cancelar nota"
      enviando={enviando}
      esperando={recarga.enviando}
      onEnviar={aoEnviar}
    >
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{numeroDaNota(numero)}</h2>
        <p>{cliente}</p>
        <p>{`Entrega ${diaDaSemana(dataEntrega)}`}</p>
        <p>{`${pendencias > 0 ? 'Total até agora' : 'Total'} ${reais(totalCentavos)}`}</p>
      </div>
      <p>Todos os pedidos desta nota serão cancelados. Não dá para desfazer.</p>
      <Campo
        ref={campo}
        rotulo="Motivo"
        name="motivo"
        autoComplete="off"
        maxLength={200}
        dica="O cliente vai ver este texto."
        value={motivo}
        onChange={(event) => setMotivo(event.target.value)}
        erro={doCampo}
      />
    </Formulario>
  );
}

function Aberta({ id }: { id: string }) {
  const [motivo, setMotivo] = useState('');
  const consulta = useQuery({ queryKey: ['formulario-da-nota', id], queryFn: ({ signal }) => buscarNota(id, signal), ...SO_AO_ABRIR });
  if (notaSumiu(consulta.error)) return <NotaNaoEncontrada />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(nota) =>
        nota.status === 'entregue' || nota.status === 'cancelada' ? (
          <NaoEncontrado texto="Esta nota não pode ser cancelada." caminho={verNota(id)} acao="Ver nota" />
        ) : (
          <FormularioDeCancelar
            key={consulta.dataUpdatedAt}
            {...{ nota, motivo, setMotivo }}
            verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))}
          />
        )
      }
    </Consulta>
  );
}

export default function CancelarNota() {
  const id = useSearchParams().get('nota');
  return id ? <Aberta key={id} id={id} /> : <NotaNaoEncontrada />;
}

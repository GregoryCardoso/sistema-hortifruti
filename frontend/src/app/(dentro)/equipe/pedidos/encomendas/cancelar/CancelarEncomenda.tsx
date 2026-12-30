'use client';

import { useSearchParams } from 'next/navigation';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { emTexto, encomendaEncerrou, MUDA_COM_ENCOMENDA } from '@/lib/encomendas';
import { useGravacao } from '@/lib/envio';
import { verEncomenda } from '@/lib/telas';
import { cancelarEncomenda } from '@/services/api';
import type { EncomendaCompleta } from '@/types/api';
import styles from '../Encomendas.module.css';
import { EncomendaNaoEncontrada, SoAChegar, VerEncomenda } from '../Partes';

const PRONTOS = ['Não vai chegar', 'Lancei errado'];

function FormularioDeCancelar({ encomenda }: { encomenda: EncomendaCompleta }) {
  const { id, aChegar, fornecedor } = encomenda;
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verEncomenda(id), muda: MUDA_COM_ENCOMENDA });
  const { escolha, grupo, campo, conferir } = useMotivo(erro, limparErro);

  function aoEnviar() {
    const motivo = conferir();
    if (motivo !== null) void gravar({ acao: () => cancelarEncomenda(id, motivo), aviso: 'Encomenda cancelada.', sujeito: `A encomenda de ${fornecedor}`, feito: 'cancelada' });
  }

  return (
    <Formulario
      erro={erro && !escolha.doCampo ? erro.message : undefined}
      saida={encomendaEncerrou(erro) && <VerEncomenda id={id} />}
      botao="Cancelar o que falta"
      enviando={enviando}
      onEnviar={aoEnviar}
    >
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{`${aChegar > 1 ? 'Faltam' : 'Falta'} ${emTexto({ ...encomenda, quantidade: aChegar })}.`}</h2>
        <p>O que já chegou continua.</p>
      </div>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

export default function CancelarEncomenda() {
  const id = useSearchParams().get('encomenda');
  return id ? <SoAChegar key={id} id={id}>{(encomenda) => <FormularioDeCancelar encomenda={encomenda} />}</SoAChegar> : <EncomendaNaoEncontrada />;
}

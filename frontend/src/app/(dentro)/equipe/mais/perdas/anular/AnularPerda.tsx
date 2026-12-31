'use client';

import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { diaEHora } from '@/lib/datas';
import { useGravacao } from '@/lib/envio';
import { MUDA_COM_PERDA, perdaEmTexto, usePerdas } from '@/lib/perdas';
import { PERDAS } from '@/lib/telas';
import { anularPerda } from '@/services/api';
import type { Perda } from '@/types/api';
import styles from '../Perdas.module.css';

const PRONTOS = ['Quantidade errada', 'Produto errado'];

const SemAnular = ({ texto }: { texto: string }) => <NaoEncontrado texto={texto} caminho={PERDAS} acao="Ver perdas" />;

function FormularioDeAnular({ perda }: { perda: Perda }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PERDAS, muda: MUDA_COM_PERDA });
  const { escolha, grupo, campo, conferir } = useMotivo(erro, limparErro);

  function aoEnviar() {
    const motivo = conferir();
    if (motivo !== null) void gravar({ acao: () => anularPerda(perda.id, motivo), aviso: 'Perda anulada.', sujeito: `A perda de ${perda.nome}`, feito: 'anulada' });
  }

  return (
    <Formulario erro={erro && !escolha.doCampo ? erro.message : undefined} botao="Anular perda" enviando={enviando} onEnviar={aoEnviar}>
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{perdaEmTexto(perda)}</h2>
        <p>{`${diaEHora(perda.lancadoEm)}, ${perda.lancadoPor}`}</p>
      </div>
      <p>Ela deixa de contar e continua na lista, como anulada.</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

function Aberta({ id, perdas }: { id: string; perdas: Perda[] }) {
  // A de quando a tela abriu: depois de anular, a lista muda antes de a tela trocar.
  const [perda] = useState(() => perdas.find((p) => p.id === id));
  if (!perda) return <SemAnular texto="Perda não encontrada." />;
  return perda.anulacao ? <SemAnular texto="Esta perda já foi anulada." /> : <FormularioDeAnular perda={perda} />;
}

export default function AnularPerda() {
  const id = useSearchParams().get('id');
  const consulta = usePerdas();
  if (!id) return <SemAnular texto="Perda não encontrada." />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {({ perdas }) => <Aberta key={id} id={id} perdas={perdas} />}
    </Consulta>
  );
}

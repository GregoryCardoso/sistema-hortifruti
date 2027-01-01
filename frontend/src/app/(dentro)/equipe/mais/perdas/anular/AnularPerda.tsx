'use client';

import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { diaEHora } from '@/lib/datas';
import { useGravacao } from '@/lib/envio';
import { MUDA_COM_PERDA, perdaEmTexto } from '@/lib/perdas';
import { PERDAS } from '@/lib/telas';
import { anularPerda } from '@/services/api';
import type { Perda } from '@/types/api';
import AbrirPerda from '../AbrirPerda';
import styles from '../Perdas.module.css';

const PRONTOS = ['Quantidade errada', 'Produto errado'];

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

export default function AnularPerda() {
  return <AbrirPerda jaAnulada="Esta perda já foi anulada.">{(perda) => <FormularioDeAnular perda={perda} />}</AbrirPerda>;
}

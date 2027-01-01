'use client';

import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { MUDA_COM_VENDA } from '@/lib/pedra';
import { VENDAS_DA_PEDRA } from '@/lib/telas';
import { anularVendaNaPedra } from '@/services/api';
import type { VendaNaPedra } from '@/types/api';
import AbrirVenda from '../AbrirVenda';
import DetalhesDaVenda from '../DetalhesDaVenda';
import styles from '../Pedra.module.css';

const PRONTOS = ['Valor errado', 'Forma de pagamento errada', 'Produto errado', 'Lançada duas vezes'];

function FormularioDeAnular({ venda }: { venda: VendaNaPedra }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: VENDAS_DA_PEDRA, muda: MUDA_COM_VENDA });
  const { escolha, grupo, campo, conferir } = useMotivo(erro, limparErro);
  const valor = reais(venda.totalCentavos);

  function aoEnviar() {
    const motivo = conferir();
    if (motivo !== null) void gravar({ acao: () => anularVendaNaPedra(venda.id, motivo), aviso: 'Venda anulada.', sujeito: `A venda de ${valor}`, feito: 'anulada' });
  }

  return (
    <Formulario erro={erro && !escolha.doCampo ? erro.message : undefined} botao="Anular venda" enviando={enviando} onEnviar={aoEnviar}>
      <div className={styles.dados}>
        <h2 className={styles.valor}>{valor}</h2>
        <span>{[diaEHora(venda.vendidaEm), venda.vendidoPor].filter(Boolean).join(', ')}</span>
        <DetalhesDaVenda venda={venda} />
      </div>
      <p>Ela sai dos totais e continua na lista, como anulada. Para só mudar o que está errado, volte e toque em Corrigir.</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

export default function AnularVenda() {
  return <AbrirVenda jaAnulada="Esta venda já foi anulada.">{(venda) => <FormularioDeAnular venda={venda} />}</AbrirVenda>;
}

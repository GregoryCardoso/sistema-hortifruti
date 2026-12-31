'use client';

import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { MUDA_COM_VENDA, useVendasDoDia } from '@/lib/pedra';
import { VENDAS_DA_PEDRA } from '@/lib/telas';
import { anularVendaNaPedra } from '@/services/api';
import type { VendaNaPedra } from '@/types/api';
import DetalhesDaVenda from '../DetalhesDaVenda';
import styles from '../Pedra.module.css';

const PRONTOS = ['Valor errado', 'Forma de pagamento errada', 'Produto errado', 'Lançada duas vezes'];

const SemAnular = ({ texto }: { texto: string }) => <NaoEncontrado texto={texto} caminho={VENDAS_DA_PEDRA} acao="Ver vendas do dia" />;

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
      <p>Ela sai dos totais e continua na lista, como anulada. Se precisar, lance de novo do jeito certo.</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

function Aberta({ id, vendas }: { id: string; vendas: VendaNaPedra[] }) {
  const achada = vendas.find((venda) => venda.id === id);
  // A de quando a tela abriu: depois de anular, a lista muda antes de a tela trocar.
  const [aberta, setAberta] = useState(achada);
  if (!aberta && achada) setAberta(achada);
  if (!aberta) return <SemAnular texto="Venda não encontrada." />;
  return aberta.anulacao ? <SemAnular texto="Esta venda já foi anulada." /> : <FormularioDeAnular venda={aberta} />;
}

export default function AnularVenda() {
  const busca = useSearchParams();
  const id = busca.get('venda');
  const consulta = useVendasDoDia(busca.get('data') ?? '');
  if (!id) return <SemAnular texto="Venda não encontrada." />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {({ vendas }) => <Aberta key={id} id={id} vendas={vendas} />}
    </Consulta>
  );
}

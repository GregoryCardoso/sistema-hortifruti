'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import Selecao from '@/components/ui/Selecao';
import { nomeDoProduto } from '@/lib/coleta';
import { haQuantosDias, precoPorUnidade, useEncomendas } from '@/lib/encomendas';
import { useMemoria } from '@/lib/memoria';
import { mostrarQuantidade } from '@/lib/quantidade';
import { NOVA_ENCOMENDA, verEncomenda } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { Encomenda, Encomendas, SituacaoDasEncomendas } from '@/types/api';
import styles from './Encomendas.module.css';

function destaqueDe({ situacao, quantidade, chegou, aChegar }: Encomenda): string {
  if (situacao === 'a_chegar') return `Falta chegar ${mostrarQuantidade(aChegar)}`;
  return situacao === 'completa' ? `Chegou tudo, ${mostrarQuantidade(quantidade)}` : `Cancelada. Chegou ${mostrarQuantidade(chegou)} de ${mostrarQuantidade(quantidade)}`;
}

function detalhesDe(encomenda: Encomenda, hoje: string): (string | null)[] {
  const { situacao, quantidade, chegou, precoCentavos, encomendadoEm } = encomenda;
  const partes = [
    situacao === 'a_chegar' && chegou > 0 && `Chegou ${mostrarQuantidade(chegou)} de ${mostrarQuantidade(quantidade)}`,
    haQuantosDias(encomendadoEm, hoje),
    precoCentavos === null && precoPorUnidade(encomenda),
  ];
  return [partes.filter(Boolean).join('. '), precoCentavos === null ? null : precoPorUnidade(encomenda)];
}

function DoFornecedor({ encomendas, hoje }: { encomendas: Encomenda[]; hoje: string }) {
  const id = useId();
  const [{ fornecedor, fornecedorAtivo }] = encomendas;
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <div className={styles.dados}>
        <h2 id={id} className={styles.titulo}>
          {fornecedor}
        </h2>
        {!fornecedorAtivo && <span className={styles.etiqueta}>Desativado</span>}
      </div>
      <Cartoes>
        {encomendas.map((encomenda) => (
          <Cartao key={encomenda.id} href={verEncomenda(encomenda.id)} titulo={nomeDoProduto(encomenda)} destaque={destaqueDe(encomenda)} detalhes={detalhesDe(encomenda, hoje)} />
        ))}
      </Cartoes>
    </section>
  );
}

// Os fornecedores na ordem em que aparecem: a do servidor já é a certa. O nome é único no cadastro.
function Lista({ lista: { hoje, encomendas }, situacao }: { lista: Encomendas; situacao: SituacaoDasEncomendas }) {
  const toque = useToqueNaLinhaCerta();
  const fornecedores = [...new Set(encomendas.map(({ fornecedor }) => fornecedor))];
  return (
    <div {...toque} className={styles.tela}>
      {encomendas.length === 0 && <p>{situacao === 'abertas' ? 'Nada a chegar.' : 'Nenhuma encomenda encerrada.'}</p>}
      {fornecedores.map((fornecedor) => (
        <DoFornecedor key={fornecedor} encomendas={encomendas.filter((e) => e.fornecedor === fornecedor)} hoje={hoje} />
      ))}
    </div>
  );
}

const ABERTAS: SituacaoDasEncomendas = 'abertas';

export default function ListaDeEncomendas() {
  // O campo usa o estado, que muda na hora. A memória é para quando a pessoa volta.
  const [guardada, guardar] = useMemoria('situacao-das-encomendas', ABERTAS);
  const [situacao, setSituacao] = useState(guardada);
  const consulta = useEncomendas(situacao);
  return (
    <div className={styles.tela}>
      <Selecao
        rotulo="Mostrar"
        name="situacao"
        value={situacao}
        onChange={(event) => {
          const nova = event.target.value as SituacaoDasEncomendas;
          setSituacao(nova);
          guardar(nova);
        }}
      >
        <option value="abertas">A chegar</option>
        <option value="encerradas">Encerradas</option>
      </Selecao>
      <Consulta key={situacao} consulta={consulta}>
        {(lista) => <Lista lista={lista} situacao={situacao} />}
      </Consulta>
      <AcaoDaTela>
        <Link href={NOVA_ENCOMENDA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Nova encomenda
        </Link>
      </AcaoDaTela>
    </div>
  );
}

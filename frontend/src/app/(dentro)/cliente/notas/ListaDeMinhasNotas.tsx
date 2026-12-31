'use client';

import { useState } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Button from '@/components/ui/Button';
import Selecao from '@/components/ui/Selecao';
import { diaDaSemana } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { CONTROLE_INTERNO, NOME_DA_MINHA_NOTA, useFiltroDasMinhasNotas, useMinhasNotas, type FiltroDasMinhasNotas } from '@/lib/minhasNotas';
import { numeroDaNota } from '@/lib/pedidos';
import { telaDaMinhaNota } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { MinhaNota } from '@/types/api';
import styles from './MinhasNotas.module.css';

const FILTROS: [FiltroDasMinhasNotas, string][] = [['', 'Todas'], ['pendente', 'Pendentes'], ['parcial', 'Parciais'], ['pago', 'Pagas']];
const VAZIAS: Record<FiltroDasMinhasNotas, string> = {
  '': 'Você ainda não tem nota. As notas aparecem aqui depois da entrega.',
  pendente: 'Nenhuma nota pendente.',
  parcial: 'Nenhuma nota parcial.',
  pago: 'Nenhuma nota paga.',
};

type PropsDosCartoes = { notas: MinhaNota[]; vazia: string; temMais: boolean; buscando: boolean; falhou: boolean; onMais: () => void };

// Nota entregue agora entra em cima e empurra as outras, e as mais antigas empurram o botão.
function CartoesDasNotas({ notas, vazia, temMais, buscando, falhou, onMais }: PropsDosCartoes) {
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.secao}>
      {notas.length === 0 ? (
        <p>{vazia}</p>
      ) : (
        <Cartoes>
          {notas.map(({ id, numero, dataEntrega, endereco, totalCentavos, saldoCentavos, situacaoPagamento }) => (
            <Cartao
              key={id}
              href={telaDaMinhaNota(id)}
              titulo={numeroDaNota(numero)}
              detalhes={[`Entrega ${diaDaSemana(dataEntrega)}`, endereco, `Total ${reais(totalCentavos)}`, saldoCentavos > 0 ? `Falta ${reais(saldoCentavos)}` : null]}
              etiquetas={[NOME_DA_MINHA_NOTA[situacaoPagamento]]}
            />
          ))}
        </Cartoes>
      )}
      {temMais && (
        <Button variant="secundaria" loading={buscando} onClick={onMais}>
          Ver mais antigas
        </Button>
      )}
      {/* Embaixo do botão, para não o tirar do lugar. */}
      {temMais && falhou && (
        <p role="alert" className={styles.erro}>
          Não foi possível buscar as mais antigas. Tente de novo.
        </p>
      )}
    </div>
  );
}

function Lista({ situacao }: { situacao: FiltroDasMinhasNotas }) {
  const { data, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } = useMinhasNotas(situacao);
  // A falha ao buscar as mais antigas aparece junto do botão: o que já está na tela não ficou velho.
  const consulta = { data, error: isFetchNextPageError ? null : error, refetch };
  return (
    <Consulta consulta={consulta}>
      {({ pages }) => (
        <CartoesDasNotas
          notas={pages.flatMap(({ notas }) => notas)}
          vazia={VAZIAS[situacao]}
          temMais={hasNextPage}
          buscando={isFetchingNextPage}
          falhou={isFetchNextPageError}
          onMais={() => void fetchNextPage()}
        />
      )}
    </Consulta>
  );
}

export default function ListaDeMinhasNotas() {
  // O campo usa o estado, que muda na hora. A memória é para quando a pessoa volta.
  const [guardada, guardar] = useFiltroDasMinhasNotas();
  const [situacao, setSituacao] = useState(guardada);
  function mudar(nova: FiltroDasMinhasNotas) {
    setSituacao(nova);
    guardar(nova);
  }
  return (
    <div className={styles.tela}>
      <Selecao rotulo="Mostrar" name="situacao" value={situacao} onChange={(event) => mudar(event.target.value as FiltroDasMinhasNotas)}>
        {FILTROS.map(([valor, nome]) => (
          <option key={valor} value={valor}>
            {nome}
          </option>
        ))}
      </Selecao>
      <Lista key={situacao} situacao={situacao} />
      <p className={styles.suave}>{CONTROLE_INTERNO}</p>
    </div>
  );
}

'use client';

import Link from 'next/link';
import AcaoDaTela from '@/components/AcaoDaTela';
import AguardandoEnvio from '@/components/AguardandoEnvio';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { diaEHora, hora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { CAMPO_DA_FORMA, DIA_DA_PEDRA, FORMAS, useRecomecarCorrecao, useVendasDoDia, useVendasEsperando } from '@/lib/pedra';
import { METODOS } from '@/lib/recebimentos';
import { useQuemEntrou } from '@/lib/sessao';
import { PEDRA, telaDeAnularVenda, telaDeCorrigirVenda } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import { ApiRequestError } from '@/services/api';
import type { Usuario, VendaNaPedra, VendasDoDia } from '@/types/api';
import { DataAteHoje, useDataDoDia } from '../../DataDoDia';
import DetalhesDaVenda from '../DetalhesDaVenda';
import styles from '../Pedra.module.css';

function Linha({ venda, dia, admin }: { venda: VendaNaPedra; dia: string; admin: boolean }) {
  const { id, totalCentavos, vendidaEm, vendidoPor, anulacao } = venda;
  const recomecarCorrecao = useRecomecarCorrecao();
  const quando = [hora(vendidaEm), vendidoPor].filter(Boolean).join(', ');
  const acao = { prefetch: false, className: `${botao.button} ${botao.secundaria} ${styles.acao}` };
  const qual = `venda de ${reais(totalCentavos)}, ${quando}`;
  if (anulacao) {
    return (
      <li className={styles.linha}>
        <s className={styles.valor}>{reais(totalCentavos)}</s>
        <span>{quando}</span>
        <span className={styles.suave}>{`Anulada: ${anulacao.motivo}`}</span>
        {anulacao.por && <span className={styles.suave}>{`Por ${anulacao.por}, ${diaEHora(anulacao.em)}`}</span>}
      </li>
    );
  }
  return (
    <li className={styles.linha}>
      <span className={styles.valor}>{reais(totalCentavos)}</span>
      <span>{quando}</span>
      <DetalhesDaVenda venda={venda} />
      {admin && (
        <span className={styles.acoes}>
          <Link {...acao} href={telaDeCorrigirVenda(id, dia)} onClick={recomecarCorrecao} aria-label={`Corrigir ${qual}`}>
            Corrigir
          </Link>
          <Link {...acao} href={telaDeAnularVenda(id, dia)} aria-label={`Anular ${qual}`}>
            Anular
          </Link>
        </span>
      )}
    </li>
  );
}

function Lista({ lista: { data, totais, vendas }, admin }: { lista: VendasDoDia; admin: boolean }) {
  // A venda que chega entra em cima e põe outro "Anular" debaixo do dedo.
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.tela}>
      <div className={styles.dados}>
        <p className={styles.valor}>{`Total ${reais(totais.totalCentavos)}`}</p>
        {FORMAS.map((qual) => (
          <p key={qual}>{`${METODOS[qual]} ${reais(totais[CAMPO_DA_FORMA[qual]])}`}</p>
        ))}
      </div>
      {vendas.length === 0 ? (
        <p>Nenhuma venda neste dia.</p>
      ) : (
        <ul className={styles.linhas}>
          {vendas.map((venda) => (
            <Linha key={venda.id} venda={venda} dia={data} admin={admin} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Tela({ usuario: { id, papel } }: { usuario: Usuario }) {
  const admin = papel === 'admin';
  const [escolhido, mudarDia] = useDataDoDia(DIA_DA_PEDRA);
  // O funcionário só vê hoje.
  const dia = admin ? escolhido : '';
  const consulta = useVendasDoDia(dia);
  const esperando = useVendasEsperando(id, consulta);
  // O calendário de alguns celulares deixa escolher um dia que ainda não chegou.
  if (dia !== '' && consulta.error instanceof ApiRequestError && consulta.error.code === 'DATA_INVALIDA') mudarDia('');
  return (
    <>
      <div className={styles.tela}>
        {admin ? <DataAteHoje rotulo="Dia" data={dia} hoje={consulta.data?.hoje} onMudar={mudarDia} /> : <p>Suas vendas de hoje</p>}
        <Consulta consulta={consulta} textoAtualizando="Procurando...">
          {(lista) => <Lista key={lista.data} lista={lista} admin={admin} />}
        </Consulta>
        <AguardandoEnvio envios={esperando} explicacao="Entram no total quando chegarem." />
      </div>
      <AcaoDaTela>
        <Link href={PEDRA} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Nova venda
        </Link>
      </AcaoDaTela>
    </>
  );
}

export default function ListaDeVendas() {
  const { usuario } = useQuemEntrou();
  return usuario ? <Tela key={usuario.id} usuario={usuario} /> : null;
}

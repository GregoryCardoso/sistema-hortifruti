'use client';

import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import Consulta from '@/components/Consulta';
import MesDaConta from '@/components/MesDaConta';
import { LISTA } from '@/lib/catalogo';
import { METODOS, useMaisNova } from '@/lib/contaDoFornecedor';
import { diaDaSemana, diaEMes } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import { mostrarQuantidade } from '@/lib/quantidade';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import { verMinhasEntregas } from '@/services/api';
import type { EntregaDoFornecedor, MinhasEntregas as Conta, Recebimento } from '@/types/api';
import styles from '../../equipe/mais/fornecedores/Fornecedor.module.css';

const textoSemPreco = (n: number) =>
  n === 1 ? '1 entrega com preço a confirmar ainda não entra na conta.' : `${n} entregas com preço a confirmar ainda não entram na conta.`;

function Totais({ conta: { fornecedor, entregueCentavos, recebidoCentavos, aReceberCentavos: saldo, semPreco } }: { conta: Conta }) {
  const nome = saldo > 0 ? 'A receber' : saldo < 0 ? 'Adiantado' : 'Nada a receber';
  // Com entrega sem preço, a conta é só "até agora".
  const rotulo = semPreco > 0 ? `${nome}, até agora` : nome;
  return (
    <>
      <h2 className={styles.titulo}>{fornecedor}</h2>
      <div className={styles.dados}>
        {saldo === 0 ? (
          <p className={styles.titulo}>{rotulo}</p>
        ) : (
          <>
            <p>{rotulo}</p>
            <p className={styles.falta}>{reais(Math.abs(saldo))}</p>
          </>
        )}
        {saldo < 0 && <p>Você já recebeu mais do que o valor das entregas.</p>}
        <dl className={styles.totais}>
          {[['Entregue', entregueCentavos] as const, ['Recebido', recebidoCentavos] as const].map(([oQue, centavos]) => (
            <div key={oQue} className={styles.total}>
              <dt>{oQue}</dt>
              <dd>{reais(centavos)}</dd>
            </div>
          ))}
        </dl>
        {semPreco > 0 && <p>{textoSemPreco(semPreco)}</p>}
        <p className={styles.suave}>Os totais são de todos os meses.</p>
      </div>
    </>
  );
}

// O riscado também é dito em texto.
function UmRecebimento({ recebimento: { valorCentavos, metodo, pagoEm, estornado } }: { recebimento: Recebimento }) {
  const texto = `${reais(valorCentavos)}, ${METODOS[metodo]}, ${diaEMes(pagoEm)}`;
  return (
    <li className={styles.linha}>
      {estornado ? <s>{texto}</s> : <span className={styles.nome}>{texto}</span>}
      {estornado && <span className={styles.suave}>Estornado, não conta</span>}
    </li>
  );
}

function UmaEntrega({ entrega }: { entrega: EntregaDoFornecedor }) {
  const { nome, unidade, conteudo, quantidade, precoCentavos, totalCentavos, anulada } = entrega;
  const quanto = mostrarQuantidade(quantidade);
  const comPreco = precoCentavos !== null && totalCentavos !== null;
  return (
    <li className={styles.linha}>
      <span className={styles.nome}>{`${nome}, ${unidade}${conteudo ? ` (${conteudo})` : ''}`}</span>
      {anulada ? <s>{quanto}</s> : <span>{comPreco ? `${quanto} x ${reais(precoCentavos)}` : quanto}</span>}
      {!anulada && <span>{comPreco ? reais(totalCentavos) : 'Preço a confirmar'}</span>}
      {anulada && <span className={styles.suave}>Anulada, não conta</span>}
    </li>
  );
}

function DoMes({ conta: { entregas, recebimentos } }: { conta: Conta }) {
  const id = useId();
  const dias = [...new Set(entregas.map(({ dia }) => dia))];
  return (
    <div className={styles.tela}>
      <section aria-labelledby={`${id}-recebimentos`} className={styles.secao}>
        <h2 id={`${id}-recebimentos`} className={styles.titulo}>
          Recebimentos
        </h2>
        {recebimentos.length === 0 ? (
          <p>Nenhum recebimento neste mês.</p>
        ) : (
          <ul className={styles.linhas}>
            {recebimentos.map((recebimento) => (
              <UmRecebimento key={recebimento.id} recebimento={recebimento} />
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby={`${id}-entregas`} className={styles.secao}>
        <h2 id={`${id}-entregas`} className={styles.titulo}>
          Entregas
        </h2>
        {dias.length === 0 && <p>Nenhuma entrega neste mês.</p>}
        {dias.map((dia) => (
          <div key={dia} className={styles.secao}>
            <h3>{diaDaSemana(dia).replace(/^./, (letra) => letra.toUpperCase())}</h3>
            <ul className={styles.linhas}>
              {entregas.filter((entrega) => entrega.dia === dia).map((entrega) => (
                <UmaEntrega key={entrega.id} entrega={entrega} />
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

// Nem anulada nem estornado: os meses são só o de hoje, e ele está vazio.
const nuncaEntregou = ({ meses, mes, entregas, recebimentos }: Conta) => meses.length === 1 && meses[0] === mes && entregas.length === 0 && recebimentos.length === 0;

// Só leitura. Nada daqui fica guardado no aparelho: dinheiro antigo mostrado como atual enganaria.
export default function MinhasEntregas() {
  const [mes, mudarMes] = useState('');
  const consulta = useQuery({ queryKey: ['minhas-entregas', mes], queryFn: ({ signal }) => verMinhasEntregas(mes, signal), ...LISTA });
  const { data, error, refetch } = consulta;
  const vista = useMaisNova(consulta);
  const toque = useToqueNaLinhaCerta();
  // Sem nada do mês pedido, quem avisa é o lugar das listas. Com algo antigo, o aviso vale para a tela toda.
  const erroDaTela = vista && !data ? null : error;
  return (
    <Consulta consulta={{ data: vista, error: erroDaTela, refetch }} textoAntiga="Não foi possível atualizar. Os valores podem estar antigos.">
      {(conta) =>
        nuncaEntregou(conta) ? (
          <div className={styles.dados}>
            <h2 className={styles.titulo}>{conta.fornecedor}</h2>
            <p>Nenhuma entrega ainda.</p>
          </div>
        ) : (
          <div {...toque} className={styles.tela}>
            <Totais conta={conta} />
            <MesDaConta hoje={conta.hoje} meses={conta.meses} aberto={mes || data?.mes} mudar={mudarMes} />
            {/* Um mês menor, ou ainda carregando, não encurta a página rolada: o campo do mês sairia do lugar. */}
            <div ref={guardarLugarNoFim}>
              <div>
                <Consulta key={mes} consulta={consulta} avisarAntiga={false}>
                  {(dele) => <DoMes conta={dele} />}
                </Consulta>
              </div>
            </div>
          </div>
        )
      }
    </Consulta>
  );
}

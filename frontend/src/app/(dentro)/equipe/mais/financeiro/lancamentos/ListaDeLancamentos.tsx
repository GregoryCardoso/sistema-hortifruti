'use client';

import Link from 'next/link';
import { useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import Selecao from '@/components/ui/Selecao';
import { diaEMes, diaMesEAno, mesPorExtenso } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useLancamentos, useMesDosLancamentos } from '@/lib/lancamentos';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import { LANCAR_NO_FINANCEIRO, verLancamento } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { Lancamento, LancamentosDoMes } from '@/types/api';
import styles from '../../fornecedores/Fornecedor.module.css';

function etiquetaDe({ tipo, pagoEm, anulacao }: Lancamento): string[] {
  if (anulacao) return ['Anulado'];
  return tipo === 'despesa' && !pagoEm ? ['A pagar'] : [];
}

// Paga em outro ano, o ano vai escrito: sem ele, a despesa de dezembro pareceria paga onze meses antes.
const pagaEm = (data: string, pagoEm: string) => `Pago em ${data.slice(0, 4) === pagoEm.slice(0, 4) ? diaEMes(pagoEm) : diaMesEAno(pagoEm)}`;

// O lançamento que chega entra no meio: o toque vale para a linha certa, ou para nada.
function DoMes({ lancamentos }: { lancamentos: Lancamento[] }) {
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque}>
      <Cartoes>
        {lancamentos.map((lancamento) => {
          const { id, tipo, categoria, socio, descricao, valorCentavos, data, pagoEm, anulacao } = lancamento;
          return (
            <Cartao
              key={id}
              href={verLancamento(id)}
              titulo={socio ? `${categoria}: ${socio}` : categoria}
              destaque={reais(valorCentavos)}
              riscado={anulacao !== null}
              detalhes={[diaEMes(data), descricao, tipo === 'despesa' && pagoEm && !anulacao ? pagaEm(data, pagoEm) : null]}
              etiquetas={etiquetaDe(lancamento)}
              desativado={anulacao !== null}
            />
          );
        })}
      </Cartoes>
    </div>
  );
}

export default function ListaDeLancamentos() {
  const [mes, mudarMes] = useMesDosLancamentos();
  const consulta = useLancamentos(mes);
  const { data, dataUpdatedAt } = consulta;
  // Os meses são os da resposta mais nova, de qualquer mês: o campo continua no lugar enquanto outro mês não chega, ou se ele falhar.
  const [vista, setVista] = useState<{ dados: LancamentosDoMes; em: number } | null>(null);
  if (data && (!vista || dataUpdatedAt > vista.em)) setVista({ dados: data, em: dataUpdatedAt });
  const mesDeHoje = vista?.dados.hoje.slice(0, 7) ?? '';
  const aberto = mes || mesDeHoje;
  const meses = vista?.dados.meses ?? [];
  const opcoes = meses.includes(aberto) ? meses : [...meses, aberto].sort().reverse();
  return (
    <>
      <div className={styles.tela}>
        {vista && (
          <Selecao rotulo="Mês" name="mes" value={aberto} onChange={(event) => mudarMes(event.target.value === mesDeHoje ? '' : event.target.value)}>
            {opcoes.map((um) => (
              <option key={um} value={um}>
                {mesPorExtenso(um)}
              </option>
            ))}
          </Selecao>
        )}
        {/* Um mês menor, ou ainda carregando, não encurta a página rolada. */}
        <div ref={guardarLugarNoFim}>
          <div>
            <Consulta key={mes} consulta={consulta}>
              {({ lancamentos }) => (lancamentos.length === 0 ? <p>Nenhum lançamento neste mês.</p> : <DoMes lancamentos={lancamentos} />)}
            </Consulta>
          </div>
        </div>
      </div>
      <AcaoDaTela>
        <Link href={LANCAR_NO_FINANCEIRO} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Lançar
        </Link>
      </AcaoDaTela>
    </>
  );
}

'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { buscaDoPeriodo, comPeriodo, diasEmTexto, reaisComSinal, usePeriodoNoEndereco, useResumo, useUltimoPeriodo } from '@/lib/financeiro';
import { naoEncolher } from '@/lib/margemDoFoco';
import { A_PAGAR, A_RECEBER, LANCAMENTOS, LANCAR_NO_FINANCEIRO, MAIS_VENDIDOS, PRECOS_DA_COMPRA, RECEBIDO_POR_PESSOA, telaDeExportar } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { ResumoFinanceiro } from '@/types/api';
import { SECUNDARIA } from '../../notas/PartesDaNota';
import fornecedor from '../fornecedores/Fornecedor.module.css';
import EscolherPeriodo, { recusaDoPeriodo } from './EscolherPeriodo';
import styles from './Financeiro.module.css';
import LinkComValor from './LinkComValor';

function Avisos({ semDespesa, comprasSemPreco: semPreco }: ResumoFinanceiro) {
  if (!semDespesa && semPreco === 0) return null;
  return (
    <div className={styles.avisos}>
      {semDespesa && <p>Nenhuma despesa lançada neste período. O resultado pode estar maior do que o real.</p>}
      {semPreco > 0 && (
        <>
          <p>{semPreco === 1 ? '1 lançamento da coleta sem preço ficou fora.' : `${semPreco} lançamentos da coleta sem preço ficaram fora.`}</p>
          <Link href={PRECOS_DA_COMPRA} prefetch={false} className={SECUNDARIA}>
            Pôr preços
          </Link>
        </>
      )}
    </div>
  );
}

type Linha = { chave?: string; nome: string; valor: string };
function Parte({ titulo, destaque, linhas }: { titulo: string; destaque?: string; linhas: Linha[] }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={fornecedor.dados}>
      <h2 id={id} className={fornecedor.titulo}>
        {titulo}
      </h2>
      {destaque && <p className={fornecedor.falta}>{destaque}</p>}
      <dl className={fornecedor.totais}>
        {linhas.map(({ nome, valor, chave = nome }) => (
          <div key={chave} className={fornecedor.total}>
            <dt>{nome}</dt>
            <dd>{valor}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Numeros({ hoje, atual, anterior, retiradas }: ResumoFinanceiro) {
  const antes = diasEmTexto(anterior, hoje);
  const resultado = (centavos: number) => reaisComSinal(centavos, 'Prejuízo');
  const movimento = (centavos: number) => reaisComSinal(centavos, 'Negativo');
  return (
    <div className={fornecedor.tela}>
      <Parte
        titulo="Resultado"
        destaque={resultado(atual.resultadoCentavos)}
        linhas={[
          { nome: antes, valor: resultado(anterior.resultadoCentavos) },
          { nome: 'Notas entregues', valor: reais(atual.notasCentavos) },
          { nome: 'Vendas na pedra', valor: reais(atual.pedraCentavos) },
          { nome: 'Outras receitas', valor: reais(atual.receitasCentavos) },
          { nome: 'Compras da coleta', valor: reais(atual.comprasCentavos) },
          { nome: 'Despesas', valor: reais(atual.despesasCentavos) },
        ]}
      />
      <Parte
        titulo="Caixa"
        linhas={[
          { nome: 'Entrou', valor: reais(atual.entrouCentavos) },
          { nome: 'Saiu', valor: reais(atual.saiuCentavos) },
          { nome: 'Movimento', valor: movimento(atual.movimentoCentavos) },
          { nome: antes, valor: movimento(anterior.movimentoCentavos) },
        ]}
      />
      <p className={fornecedor.suave}>Resultado conta o que foi vendido e gasto, pago ou não. Caixa conta o dinheiro que entrou e saiu.</p>
      {retiradas.length > 0 && <Parte titulo="Retiradas" linhas={retiradas.map(({ id, nome, valorCentavos }) => ({ chave: id, nome, valor: reais(valorCentavos) }))} />}
    </div>
  );
}

export default function Resumo() {
  const id = useId();
  const [periodo, mudarPeriodo] = usePeriodoNoEndereco();
  const [, lembrar] = useUltimoPeriodo();
  const busca = buscaDoPeriodo(periodo);
  useEffect(() => {
    lembrar(busca);
  }, [busca, lembrar]);
  const consulta = useResumo(busca);
  const { data, dataUpdatedAt } = consulta;
  // A receber e a pagar não mudam com o período: valem os da resposta mais nova, de qualquer um.
  const [vista, setVista] = useState<{ dados: ResumoFinanceiro; em: number } | null>(null);
  if (data && (!vista || dataUpdatedAt > vista.em)) setVista({ dados: data, em: dataUpdatedAt });
  const mesDeHoje = (vista?.dados.hoje ?? hojeEmSaoPaulo()).slice(0, 7);
  const mesAberto = periodo.tipo === 'mes' ? periodo.mes || (data?.atual.inicio.slice(0, 7) ?? mesDeHoje) : mesDeHoje;
  // Sempre escrito, também no mês de hoje: sem período, Recebido por pessoa abre em Hoje.
  const buscaAberta = buscaDoPeriodo(periodo.tipo === 'mes' ? { tipo: 'mes', mes: mesAberto } : periodo);
  // Os links vêm depois dos números, que mudam de altura: o toque vale para o certo, ou para nada.
  const toque = useToqueNaLinhaCerta();
  const recusa = data ? null : recusaDoPeriodo(consulta.error);
  return (
    <>
      <div className={fornecedor.tela}>
        <EscolherPeriodo periodo={periodo} onMudar={mudarPeriodo} hoje={vista?.dados.hoje} dias={data?.atual} recusa={recusa} />
        <div {...toque} className={fornecedor.tela}>
          {/* Outro período, ainda carregando ou menor, não puxa os links para cima. Recusado, não há número a esperar: não deixa vão. */}
          <div key={recusa ? 'recusa' : 'numeros'} ref={naoEncolher}>
            {/* Sempre na página: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
            <div role="status" ref={naoEncolher}>
              {data && <Avisos {...data} />}
            </div>
            {!recusa && (
              <Consulta key={busca} consulta={consulta} textoAntiga="Não foi possível atualizar. Os números podem estar antigos.">
                {(resumo) => <Numeros {...resumo} />}
              </Consulta>
            )}
          </div>
          <section aria-labelledby={id} className={styles.links}>
            <h2 id={id} className={fornecedor.titulo}>
              Hoje, de todos os meses
            </h2>
            <LinkComValor href={A_RECEBER} nome="A receber" centavos={vista?.dados.aReceberCentavos} />
            <LinkComValor href={A_PAGAR} nome="A pagar" centavos={vista?.dados.aPagarCentavos} />
            <LinkComValor href={LANCAMENTOS} nome="Lançamentos" />
            <LinkComValor href={comPeriodo(RECEBIDO_POR_PESSOA, buscaAberta)} nome="Recebido por pessoa" />
            <LinkComValor href={comPeriodo(MAIS_VENDIDOS, buscaAberta)} nome="Mais vendidos" />
            <LinkComValor href={telaDeExportar(mesAberto)} nome="Exportar mês" />
          </section>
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

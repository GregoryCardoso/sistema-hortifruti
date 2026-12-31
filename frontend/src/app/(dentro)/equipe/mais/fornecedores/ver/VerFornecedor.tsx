'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import Selecao from '@/components/ui/Selecao';
import { useContaDoFornecedor } from '@/lib/cadastros';
import { fornecedorSumiu, situacaoDaConta, textoSemPreco, useMesDaConta } from '@/lib/contaDoFornecedor';
import { diaEHora, mesPorExtenso } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import { mostrarQuantidade } from '@/lib/quantidade';
import { PRECOS_DA_COMPRA, telaDeEditarFornecedor, telaDeEstornar, telaDePagar } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { ContaDoFornecedor, LancamentoDaConta, PagamentoAoFornecedor } from '@/types/api';
import styles from '../Fornecedor.module.css';
import { FornecedorNaoEncontrado, textoDoPagamento } from '../Partes';

const SECUNDARIA = `${botao.button} ${botao.secundaria}`;

// "Anulado em 30/12, 14:00, por Rui: Quantidade errada"
const textoDeDesfeito = (feito: string, { em, por, motivo }: { em: string; por: string; motivo: string }) => `${feito} em ${diaEHora(em)}, por ${por}: ${motivo}`;

function Totais({ conta }: { conta: ContaDoFornecedor }) {
  const { fornecedor: { id, nome, telefone, ativo }, compradoCentavos, pagoCentavos, semPreco } = conta;
  const { rotulo, valor } = situacaoDaConta(conta);
  return (
    <>
      {!ativo && <p className={styles.desativado}>Este fornecedor está desativado. Você ainda pode pagar a ele.</p>}
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{nome}</h2>
        {telefone && <p>{formatarTelefone(telefone)}</p>}
      </div>
      <div className={styles.dados}>
        {valor === null ? (
          <p className={styles.titulo}>{rotulo}</p>
        ) : (
          <>
            <p>{rotulo}</p>
            <p className={styles.falta}>{valor}</p>
          </>
        )}
        <dl className={styles.totais}>
          {[['Comprado', compradoCentavos] as const, ['Pago', pagoCentavos] as const].map(([oQue, centavos]) => (
            <div key={oQue} className={styles.total}>
              <dt>{oQue}</dt>
              <dd>{reais(centavos)}</dd>
            </div>
          ))}
        </dl>
        {semPreco > 0 && <p>{textoSemPreco(semPreco)}</p>}
        <p className={styles.suave}>Os totais são de todos os meses.</p>
      </div>
      <div className={styles.secao}>
        {semPreco > 0 && (
          <Link href={PRECOS_DA_COMPRA} prefetch={false} className={SECUNDARIA}>
            Pôr preços
          </Link>
        )}
        <Link href={telaDeEditarFornecedor(id)} prefetch={false} className={SECUNDARIA}>
          Editar dados
        </Link>
      </div>
    </>
  );
}

function Pagamento({ pagamento, caminho }: { pagamento: PagamentoAoFornecedor; caminho: string }) {
  const texto = textoDoPagamento(pagamento);
  if (pagamento.estorno) {
    return (
      <li className={styles.linha}>
        <s>{texto}</s>
        <span className={styles.suave}>{textoDeDesfeito('Estornado', pagamento.estorno)}</span>
      </li>
    );
  }
  return (
    <li className={styles.linha}>
      <span className={styles.nome}>{texto}</span>
      <Link href={caminho} prefetch={false} className={`${SECUNDARIA} ${styles.estornar}`} aria-label={`Estornar ${texto}`}>
        Estornar
      </Link>
    </li>
  );
}

function Lancamento({ lancamento }: { lancamento: LancamentoDaConta }) {
  const { nome, unidade, conteudo, quantidade, lancadoEm, lancadoPor, precoCentavos, totalCentavos, anulacao } = lancamento;
  const oQue = `${mostrarQuantidade(quantidade)} ${unidade}${conteudo ? ` (${conteudo})` : ''} de ${nome}`;
  const preco = precoCentavos === null || totalCentavos === null ? 'Sem preço' : `${reais(precoCentavos)} cada, ${reais(totalCentavos)}`;
  const Texto = anulacao ? 's' : 'span';
  return (
    <li className={styles.linha}>
      <Texto className={styles.nome}>{oQue}</Texto>
      <Texto>{`${diaEHora(lancadoEm)}, ${lancadoPor}`}</Texto>
      <Texto>{preco}</Texto>
      {anulacao && <span className={styles.suave}>{textoDeDesfeito('Anulado', anulacao)}</span>}
    </li>
  );
}

function DoMes({ conta: { fornecedor, mes, pagamentos, lancamentos } }: { conta: ContaDoFornecedor }) {
  const id = useId();
  // O que chega pode pôr outro "Estornar" debaixo do dedo.
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque} className={styles.tela}>
      <section aria-labelledby={`${id}-pagamentos`} className={styles.secao}>
        <h2 id={`${id}-pagamentos`} className={styles.titulo}>
          Pagamentos
        </h2>
        {pagamentos.length === 0 ? (
          <p>Nenhum pagamento neste mês.</p>
        ) : (
          <ul className={styles.linhas}>
            {pagamentos.map((pagamento) => (
              <Pagamento key={pagamento.id} pagamento={pagamento} caminho={telaDeEstornar(fornecedor.id, pagamento.id, mes)} />
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby={`${id}-coletas`} className={styles.secao}>
        <h2 id={`${id}-coletas`} className={styles.titulo}>
          Coletas
        </h2>
        {lancamentos.length === 0 ? (
          <p>Nenhuma coleta neste mês.</p>
        ) : (
          <ul className={styles.linhas}>
            {lancamentos.map((lancamento) => (
              <Lancamento key={lancamento.id} lancamento={lancamento} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

type PropsDaConta = { conta: ContaDoFornecedor; mes: string; mudarMes: (mes: string) => void; doMes: ReturnType<typeof useContaDoFornecedor> };

function Conta({ conta, mes, mudarMes, doMes }: PropsDaConta) {
  const { hoje, meses, fornecedor } = conta;
  // Os totais e os meses podem mudar de tamanho com uma resposta nova, e o que vem abaixo desceria debaixo do dedo.
  const toque = useToqueNaLinhaCerta();
  const mesDeHoje = hoje.slice(0, 7);
  const aberto = mes || (doMes.data?.mes ?? mesDeHoje);
  const opcoes = meses.includes(aberto) ? meses : [...meses, aberto].sort().reverse();
  return (
    <>
      <div {...toque} className={styles.tela}>
        <Totais conta={conta} />
        <Selecao rotulo="Mês" name="mes" value={aberto} onChange={(event) => mudarMes(event.target.value === mesDeHoje ? '' : event.target.value)}>
          {opcoes.map((um) => (
            <option key={um} value={um}>
              {mesPorExtenso(um)}
            </option>
          ))}
        </Selecao>
        {/* Um mês menor, ou ainda carregando, não encurta a página rolada: o campo do mês sairia do lugar. */}
        <div ref={guardarLugarNoFim}>
          <div>
            <Consulta key={mes} consulta={doMes} avisarAntiga={false}>
              {(dele) => <DoMes conta={dele} />}
            </Consulta>
          </div>
        </div>
      </div>
      <AcaoDaTela>
        <Link href={telaDePagar(fornecedor.id)} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Lançar pagamento
        </Link>
      </AcaoDaTela>
    </>
  );
}

function Aberto({ id }: { id: string }) {
  const [mes, mudarMes] = useMesDaConta(id);
  const consulta = useContaDoFornecedor(id, mes);
  // Os totais são os da resposta mais nova, de qualquer mês: ficam parados enquanto outro mês não chega e nunca voltam aos de uma mais antiga.
  const [vista, setVista] = useState<{ conta: ContaDoFornecedor; em: number } | null>(null);
  const { data, error, refetch, dataUpdatedAt } = consulta;
  if (data && (!vista || dataUpdatedAt > vista.em)) setVista({ conta: data, em: dataUpdatedAt });
  if (fornecedorSumiu(error)) return <FornecedorNaoEncontrado />;
  // Sem nada do mês pedido, quem avisa é o lugar das listas. Com algo antigo, o aviso vale para a tela toda.
  const erroDaTela = vista && !data ? null : error;
  return (
    <Consulta consulta={{ data: vista?.conta, error: erroDaTela, refetch }} textoAntiga="Não foi possível atualizar.">
      {(conta) => <Conta {...{ conta, mes, mudarMes }} doMes={consulta} />}
    </Consulta>
  );
}

export default function VerFornecedor() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <FornecedorNaoEncontrado />;
}

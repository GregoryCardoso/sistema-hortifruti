'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Confirmacao from '@/components/Confirmacao';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { FotoPrivada } from '@/components/FotoDaEntrega';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { diaEHora, diaMesEAno } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { esquecerListas, FalhaParcial, useGravacao } from '@/lib/envio';
import { COMO, consultaDoLancamento, lancamentoSumiu, MUDA_COM_LANCAMENTO, NOME_DO_TIPO, pagaEm, TIPO_NA_FRASE } from '@/lib/lancamentos';
import { useAviso, useFalhas } from '@/lib/memoria';
import { METODOS } from '@/lib/recebimentos';
import { LANCAMENTOS, telaDeAnularNoFinanceiro, verLancamento } from '@/lib/telas';
import { ApiRequestError, enderecoDoComprovante, guardarComprovante, pagarDespesa, semResposta } from '@/services/api';
import type { Lancamento, LancamentoAberto, Metodo } from '@/types/api';
import styles from '../../fornecedores/Fornecedor.module.css';
import { SECUNDARIA } from '../../../notas/PartesDaNota';
import EscolherComprovante, { useComprovante } from '../EscolherComprovante';
import Opcoes from '../Opcoes';

export const LancamentoNaoEncontrado = () => <NaoEncontrado texto="Lançamento não encontrado." caminho={LANCAMENTOS} acao="Ver lançamentos" />;

export function CabecalhoDoLancamento({ lancamento: { categoria, valorCentavos, anulacao } }: { lancamento: Lancamento }) {
  return (
    <div className={styles.dados}>
      <h2 className={styles.titulo}>{categoria}</h2>
      <p className={styles.falta}>{anulacao ? <s>{reais(valorCentavos)}</s> : reais(valorCentavos)}</p>
    </div>
  );
}

// Grava algo no lançamento aberto e continua na tela, com o que voltou do servidor.
function useMudarLancamento(id: string) {
  const client = useQueryClient();
  const { gravar, ...envio } = useGravacao({ lista: verLancamento(id), muda: MUDA_COM_LANCAMENTO });
  const mostrar = (lancamento: Lancamento) => client.setQueryData(consultaDoLancamento(id).queryKey, (antes) => antes && { ...antes, lancamento });
  // Repetir é seguro. O que está na tela pode ter mudado: ela busca de novo.
  async function tentar<T>(acao: () => Promise<T>, { naTela, fora }: { naTela: string; fora: string }): Promise<T> {
    try {
      return await acao();
    } catch (err) {
      const naDuvida = podeTerGravado(err);
      if (naDuvida || (err instanceof ApiRequestError && err.code === 'LANCAMENTO_ANULADO')) esquecerListas(client, MUDA_COM_LANCAMENTO);
      if (!naDuvida) throw err;
      const { code, status } = err;
      throw new FalhaParcial({ code, status, message: `${semResposta(err) ? 'Sem resposta do sistema.' : 'Algo deu errado.'} ${naTela}` }, `Sem resposta do sistema. ${fora}`);
    }
  }
  return { ...envio, gravar, mostrar, tentar };
}

function MarcarComoPaga({ hoje, lancamento: { id, valorCentavos, categoria } }: LancamentoAberto) {
  const { avisar } = useAviso();
  const { avisarFalha } = useFalhas();
  const { enviando, erro, limparErro, gravar, mostrar, tentar } = useMudarLancamento(id);
  const [pagoEm, setPagoEm] = useState(hoje);
  const [metodo, setMetodo] = useState<Metodo | null>(null);
  const [conferiu, setConferiu] = useState(false);
  const campoData = useRef<HTMLInputElement>(null);
  const daApi = (field: string) => (erro?.field === field ? erro.message : undefined);
  const sujeito = `A despesa de ${reais(valorCentavos)} em ${categoria}`;

  // `null`: já estava paga de outro jeito, e o aviso diz como ficou.
  const avisoDe = ({ lancamento, repetido }: { lancamento: Lancamento; repetido: boolean }): string | null => {
    if (!repetido || !lancamento.pagoEm || (lancamento.pagoEm === pagoEm && lancamento.metodo === metodo)) return 'Despesa marcada como paga.';
    avisarFalha(`${sujeito} já estava marcada como paga, e nada mudou. Ficou: ${pagaEm(lancamento.pagoEm, lancamento.metodo)}. Se estiver errado, anule e lance de novo.`);
    return null;
  };
  const pagar = () =>
    void gravar({
      acao: () =>
        tentar(() => pagarDespesa(id, { pagoEm, ...(metodo && { metodo }) }), {
          naTela: 'Tente de novo: não vai marcar duas vezes.',
          fora: `${sujeito} pode ter sido marcada como paga. Confira em Lançamentos.`,
        }),
      mostrar: (feito) => {
        const texto = avisoDe(feito);
        if (texto) avisar({ texto, tela: null });
        mostrar(feito.lancamento);
      },
      avisoDeFora: (feito) => avisoDe(feito) && `${sujeito} foi marcada como paga.`,
      sujeito,
      feito: 'marcada como paga',
    });

  return (
    <section className={styles.secao} aria-labelledby="marcar-como-paga">
      <h2 id="marcar-como-paga" className={styles.titulo}>
        Marcar como paga
      </h2>
      <Campo
        ref={campoData}
        rotulo="Quando pagou"
        name="pagoEm"
        type="date"
        max={hoje}
        value={pagoEm}
        onChange={(event) => {
          setPagoEm(event.target.value);
          limparErro();
        }}
        erro={conferiu && !pagoEm ? 'Escolha a data.' : daApi('pagoEm')}
      />
      <Opcoes
        opcional
        titulo={COMO.despesa}
        name="metodo"
        opcoes={METODOS}
        escolhida={metodo}
        onEscolher={(qual) => {
          setMetodo(qual);
          limparErro();
        }}
        erro={daApi('metodo')}
      />
      <AcaoDaTela>
        <Confirmacao
          gatilho="Marcar como paga"
          variante="principal"
          pergunta={`Marcar ${reais(valorCentavos)} em ${categoria} como paga?`}
          explicacao={pagoEm && `${pagaEm(pagoEm, metodo)}. Não dá para mudar depois.`}
          acao="Marcar"
          enviando={enviando}
          erro={erro?.message}
          onAbrir={() => {
            limparErro();
            setConferiu(true);
            if (!pagoEm) campoData.current?.focus();
            return pagoEm !== '';
          }}
          onConfirmar={pagar}
        />
      </AcaoDaTela>
    </section>
  );
}

function PorComprovante({ lancamento: { id, tipo, valorCentavos } }: { lancamento: Lancamento }) {
  const { avisar } = useAviso();
  const { avisarFalha } = useFalhas();
  const comprovante = useComprovante();
  const { enviando, erro, limparErro, gravar, mostrar, tentar } = useMudarLancamento(id);
  const { escolhida, abrindo } = comprovante;
  const daQual = `da ${TIPO_NA_FRASE[tipo]} de ${reais(valorCentavos)}`;

  // Pode ser a de um envio que ficou sem resposta, ou a de outra pessoa.
  const avisarJaTinha = () => avisarFalha(`Já havia uma foto no lançamento ${daQual}, e ela não foi trocada. Confira se é a certa.`);
  const guardar = (foto: Blob) =>
    void gravar({
      acao: () =>
        tentar(() => guardarComprovante(id, foto), {
          naTela: 'Sua foto continua aqui. Tente de novo.',
          fora: `A foto ${daQual} pode não ter sido guardada. Confira em Lançamentos.`,
        }),
      mostrar: ({ lancamento, repetido }) => {
        if (repetido) avisarJaTinha();
        else avisar({ texto: 'Foto guardada.', tela: null });
        mostrar(lancamento);
      },
      avisoDeFora: ({ repetido }) => {
        if (repetido) avisarJaTinha();
        return repetido ? null : `A foto ${daQual} foi guardada.`;
      },
      sujeito: `A foto ${daQual}`,
      feito: 'guardada',
    });

  return (
    <div className={styles.secao}>
      <EscolherComprovante comprovante={comprovante} travado={enviando} onMudar={limparErro} />
      {escolhida && (
        <>
          <p>Depois de guardar, não dá para trocar a foto.</p>
          {erro && (
            <div role="alert">
              <ErroDoCampo>{erro.message}</ErroDoCampo>
            </div>
          )}
          <Button loading={enviando || abrindo} onClick={() => guardar(escolhida.foto)}>
            Guardar foto
          </Button>
        </>
      )}
    </div>
  );
}

function Dados({ lancamento }: { lancamento: Lancamento }) {
  const { tipo, data, pagoEm, metodo, socio, descricao, criadoPor, criadoEm, pagoPor } = lancamento;
  const linhas: [string, string | null][] = [
    ['Tipo', NOME_DO_TIPO[tipo]],
    ['Data', diaMesEAno(data)],
    ['Quem retirou', socio],
    ['Situação', tipo === 'despesa' ? (pagoEm ? pagaEm(pagoEm) : 'A pagar') : null],
    [COMO[tipo], metodo && METODOS[metodo]],
    ['Descrição', descricao],
    ['Lançado por', `${criadoPor}, ${diaEHora(criadoEm)}`],
    ['Marcado como pago por', pagoPor],
  ];
  return (
    <dl className={styles.totais}>
      {linhas.map(
        ([nome, texto]) =>
          texto && (
            <div key={nome} className={styles.total}>
              <dt>{nome}</dt>
              <dd>{texto}</dd>
            </div>
          )
      )}
    </dl>
  );
}

function TelaDoLancamento({ hoje, lancamento }: LancamentoAberto) {
  const { id, tipo, pagoEm, temComprovante, anulacao } = lancamento;
  const aPagar = tipo === 'despesa' && !pagoEm && !anulacao;
  const semFoto = !temComprovante && !anulacao;
  const conteudo = useRef<HTMLDivElement>(null);
  // O botão tocado some depois de dar certo: o foco vai para o lançamento, e não para o começo da página.
  const abriu = useRef(false);
  useEffect(() => {
    if (abriu.current && document.activeElement === document.body) conteudo.current?.focus({ preventScroll: true });
    abriu.current = true;
  }, [aPagar, semFoto]);
  return (
    <div ref={conteudo} tabIndex={-1} role="group" aria-label="Lançamento" className={styles.tela}>
      <CabecalhoDoLancamento lancamento={lancamento} />
      {anulacao && <p className={styles.desativado}>{`Anulado em ${diaEHora(anulacao.em)}, por ${anulacao.por}. Motivo: ${anulacao.motivo}`}</p>}
      <Dados lancamento={lancamento} />
      {temComprovante && <FotoPrivada url={enderecoDoComprovante(id)} nome="Foto do comprovante" />}
      {aPagar && <MarcarComoPaga hoje={hoje} lancamento={lancamento} />}
      {semFoto && <PorComprovante lancamento={lancamento} />}
      {!anulacao && (
        <Link href={telaDeAnularNoFinanceiro(id)} prefetch={false} className={SECUNDARIA}>
          Anular
        </Link>
      )}
    </div>
  );
}

function Aberto({ id }: { id: string }) {
  const consulta = useQuery(consultaDoLancamento(id));
  if (lancamentoSumiu(consulta.error)) return <LancamentoNaoEncontrado />;
  return (
    <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar.">
      {(aberto) => <TelaDoLancamento {...aberto} />}
    </Consulta>
  );
}

export default function VerLancamento() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <LancamentoNaoEncontrado />;
}

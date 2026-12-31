'use client';

import { useSearchParams } from 'next/navigation';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { diaMesEAno } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { FalhaParcial, useGravacao } from '@/lib/envio';
import { lancamentoSumiu, MUDA_COM_LANCAMENTO, NOME_DO_TIPO, textoLimpo, TIPO_NA_FRASE, useLancamentoAoAbrir } from '@/lib/lancamentos';
import { useFalhas } from '@/lib/memoria';
import { verLancamento } from '@/lib/telas';
import { anularNoFinanceiro, semResposta } from '@/services/api';
import type { Lancamento } from '@/types/api';
import { CabecalhoDoLancamento, LancamentoNaoEncontrado } from '../lancamento/VerLancamento';

const PRONTOS = ['Valor errado', 'Data errada', 'Categoria errada', 'Lançado duas vezes'];

function FormularioDeAnular({ lancamento }: { lancamento: Lancamento }) {
  const { id, tipo, socio, data, valorCentavos } = lancamento;
  const { avisarFalha } = useFalhas();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verLancamento(id), muda: MUDA_COM_LANCAMENTO });
  const { escolha, grupo, campo, conferir } = useMotivo(erro, limparErro);
  const sujeito = `A ${TIPO_NA_FRASE[tipo]} de ${reais(valorCentavos)}`;

  // Repetir não muda nada: vale a primeira anulação.
  async function anular(motivo: string): Promise<Lancamento['anulacao']> {
    try {
      return (await anularNoFinanceiro(id, motivo)).anulacao;
    } catch (err) {
      if (!podeTerGravado(err)) throw err;
      const { code, status } = err;
      throw new FalhaParcial(
        { code, status, message: `${semResposta(err) ? 'Sem resposta do sistema.' : 'Algo deu errado.'} Tente de novo: não vai anular duas vezes.` },
        `Sem resposta do sistema. ${sujeito} pode ter sido anulada. Confira em Lançamentos.`
      );
    }
  }

  function aoEnviar() {
    const motivo = conferir();
    if (motivo === null) return;
    // `null`: já estava anulado com outro motivo, e o aviso diz qual ficou.
    const avisoDe = (anulacao: Lancamento['anulacao']) => {
      if (!anulacao || anulacao.motivo === textoLimpo(motivo)) return 'Lançamento anulado.';
      avisarFalha(`${sujeito} já tinha sido anulada por ${anulacao.por}. Ficou o primeiro motivo: ${anulacao.motivo}.`);
      return null;
    };
    void gravar({ acao: () => anular(motivo), aviso: avisoDe, avisoDeFora: (anulacao) => avisoDe(anulacao) && `${sujeito} foi anulada.`, sujeito, feito: 'anulada' });
  }

  return (
    <Formulario erro={erro && !escolha.doCampo ? erro.message : undefined} botao="Anular lançamento" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <CabecalhoDoLancamento lancamento={lancamento} />
      <p>{[NOME_DO_TIPO[tipo], socio, diaMesEAno(data)].filter(Boolean).join(', ')}</p>
      <p>Ele deixa de contar e continua na lista, como anulado. Não dá para desfazer.</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

function Aberto({ id }: { id: string }) {
  const consulta = useLancamentoAoAbrir(id);
  if (lancamentoSumiu(consulta.error)) return <LancamentoNaoEncontrado />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {({ lancamento }) =>
        lancamento.anulacao ? <NaoEncontrado texto="Este lançamento já foi anulado." caminho={verLancamento(id)} acao="Ver lançamento" /> : <FormularioDeAnular lancamento={lancamento} />
      }
    </Consulta>
  );
}

export default function AnularNoFinanceiro() {
  const id = useSearchParams().get('lancamento');
  return id ? <Aberto key={id} id={id} /> : <LancamentoNaoEncontrado />;
}

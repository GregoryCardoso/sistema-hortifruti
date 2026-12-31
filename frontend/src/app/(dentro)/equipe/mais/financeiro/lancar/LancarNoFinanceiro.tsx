'use client';

import { useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import AvisoReservado from '@/components/AvisoReservado';
import CampoDeDinheiro from '@/components/CampoDeDinheiro';
import Confirmacao from '@/components/Confirmacao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { diaMesEAno } from '@/lib/datas';
import { ERROS_DO_VALOR, lerValor, mostrarPreco, reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { COMO, emMetodo, lancamentoEmTexto, MUDA_COM_LANCAMENTO, NOME_DO_TIPO, pagaEm, textoLimpo, TIPO_NA_FRASE, useMesDosLancamentos, useOpcoesDoFinanceiro } from '@/lib/lancamentos';
import { useFalhas } from '@/lib/memoria';
import { METODOS } from '@/lib/recebimentos';
import { LANCAMENTOS, verLancamento } from '@/lib/telas';
import { useUmaVez } from '@/lib/umaVez';
import { guardarComprovante, lancarNoFinanceiro } from '@/services/api';
import type { Lancamento, LancamentoParaGravar, Metodo, OpcoesDoFinanceiro, TipoDeLancamento } from '@/types/api';
import styles from '../../fornecedores/Fornecedor.module.css';
import EscolherComprovante, { useComprovante } from '../EscolherComprovante';
import Opcoes from '../Opcoes';

const COMPRA = 'Compra de mercadoria';
const AVISO_DA_COMPRA = 'Só para compra que não passou pela Coleta. A da Coleta já entra sozinha.';
const AVISO_DA_RECEITA = 'Não lance aqui pagamento de nota nem venda na pedra. Eles já entram sozinhos.';
const SIM_OU_NAO = { sim: 'Sim', nao: 'Não' };
const ESCOLHA_A_DATA = 'Escolha a data.';

type Digitado = {
  tipo: TipoDeLancamento | null;
  valor: string;
  categoriaId: string;
  socioId: string;
  data: string;
  pago: keyof typeof SIM_OU_NAO | null;
  pagoEm: string;
  metodo: Metodo | null;
  descricao: string;
};
type Dados = Omit<LancamentoParaGravar, 'id'>;
// `falha`: algo não ficou como a pessoa pediu. É o único aviso.
type Feito = { lancamento: Lancamento; falha: string | null };

// O que ainda falta, por campo.
function faltas({ tipo, valor, categoriaId, socioId, data, pago, pagoEm }: Digitado) {
  const lido = lerValor(valor);
  return {
    tipo: tipo ? undefined : 'Escolha despesa, outra receita ou retirada.',
    valor: 'erro' in lido ? lido.erro : undefined,
    categoria: tipo === 'retirada' || categoriaId ? undefined : 'Escolha uma categoria da lista.',
    socio: tipo !== 'retirada' || socioId ? undefined : 'Escolha quem retirou.',
    data: data ? undefined : ESCOLHA_A_DATA,
    pago: tipo !== 'despesa' || pago ? undefined : 'Diga se já foi pago.',
    pagoEm: tipo !== 'despesa' || pago !== 'sim' || pagoEm ? undefined : ESCOLHA_A_DATA,
  };
}

// Só o que vale para o tipo: a API recusa o resto.
function montar(digitado: Digitado, categorias: OpcoesDoFinanceiro['categorias']): Dados | null {
  const { tipo, valor, categoriaId, socioId, data, pago, pagoEm, metodo } = digitado;
  const lido = lerValor(valor);
  if (!tipo || !('centavos' in lido) || Object.values(faltas(digitado)).some(Boolean)) return null;
  const descricao = textoLimpo(digitado.descricao);
  const aPagar = tipo === 'despesa' && pago !== 'sim';
  return {
    tipo,
    // A da retirada é uma só.
    categoriaId: tipo === 'retirada' ? (categorias.find((uma) => uma.tipo === 'retirada')?.id ?? '') : categoriaId,
    valorCentavos: lido.centavos,
    data,
    ...(descricao && { descricao }),
    ...(tipo === 'despesa' && pago === 'sim' && { pagoEm }),
    ...(metodo && !aPagar && { metodo }),
    ...(tipo === 'retirada' && { socioId }),
  };
}

function Formulario({ opcoes: { hoje, categorias, socios } }: { opcoes: OpcoesDoFinanceiro }) {
  const { avisarFalha } = useFalhas();
  const [, mudarMes] = useMesDosLancamentos();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: LANCAMENTOS, muda: MUDA_COM_LANCAMENTO });
  const umaVez = useUmaVez(MUDA_COM_LANCAMENTO);
  const comprovante = useComprovante();
  const [digitado, setDigitado] = useState<Digitado>({ tipo: null, valor: '', categoriaId: '', socioId: '', data: hoje, pago: null, pagoEm: hoje, metodo: null, descricao: '' });
  const [conferiu, setConferiu] = useState(false);
  // Saiu do campo, ou tentou lançar, com o valor errado.
  const [reclamar, setReclamar] = useState(false);
  const grupoDoTipo = useRef<HTMLFieldSetElement>(null);
  const campoValor = useRef<HTMLInputElement>(null);
  const campoCategoria = useRef<HTMLSelectElement>(null);
  const campoSocio = useRef<HTMLSelectElement>(null);
  const campoData = useRef<HTMLInputElement>(null);
  const grupoDoPago = useRef<HTMLFieldSetElement>(null);
  const campoPagoEm = useRef<HTMLInputElement>(null);

  const { tipo, valor, categoriaId, socioId, data, pago, pagoEm, metodo, descricao } = digitado;
  const falta = faltas(digitado);
  const dados = montar(digitado, categorias);
  const nomeDaCategoria = categorias.find(({ id }) => id === dados?.categoriaId)?.nome ?? '';
  const nomeDoSocio = tipo === 'retirada' ? (socios.find(({ id }) => id === socioId)?.nome ?? null) : null;

  function mudar(parte: Partial<Digitado>) {
    setDigitado((atual) => ({ ...atual, ...parte }));
    limparErro();
  }
  const daApi = (field: string) => (erro?.field === field ? erro.message : undefined);
  const erroDe = (campo: keyof typeof falta, field: string) => (conferiu ? falta[campo] : undefined) ?? daApi(field);

  function abrirPergunta() {
    limparErro();
    setConferiu(true);
    setReclamar(true);
    // Na ordem da tela.
    const lugares = { tipo: grupoDoTipo, valor: campoValor, categoria: campoCategoria, socio: campoSocio, data: campoData, pago: grupoDoPago, pagoEm: campoPagoEm };
    const primeira = (Object.keys(lugares) as (keyof typeof lugares)[]).find((campo) => falta[campo]);
    if (primeira) lugares[primeira].current?.focus();
    return !primeira;
  }

  const igual = (gravado: Lancamento, enviado: Dados) =>
    gravado.tipo === enviado.tipo && gravado.categoria === nomeDaCategoria && gravado.valorCentavos === enviado.valorCentavos && gravado.data === enviado.data &&
    gravado.descricao === (enviado.descricao ?? null) && gravado.pagoEm === (enviado.tipo === 'despesa' ? (enviado.pagoEm ?? null) : enviado.data) &&
    gravado.metodo === (enviado.metodo ?? null) && gravado.socio === nomeDoSocio;

  async function enviar(novo: Dados, foto: Blob | undefined): Promise<Feito> {
    const nome = TIPO_NA_FRASE[novo.tipo];
    const { lancamento, repetido } = await umaVez((id) => lancarNoFinanceiro({ id, ...novo }), {
      naTela: 'Tente de novo: não vai lançar duas vezes.',
      fora: `Sem resposta do sistema. A ${nome} de ${reais(novo.valorCentavos)} pode ter sido lançada. Confira em Lançamentos.`,
      ja: 'O primeiro envio pode já ter sido lançado. Confira em Lançamentos antes de lançar de novo.',
    });
    // Volta no mês em que ele aparece.
    const mesDele = lancamento.data.slice(0, 7);
    mudarMes(mesDele === hoje.slice(0, 7) ? '' : mesDele);
    const semFoto = foto ? ' A foto não foi enviada.' : '';
    if (lancamento.anulacao) return { lancamento, falha: `O primeiro envio já tinha chegado e foi anulado. ${lancamentoEmTexto(lancamento)}${semFoto} Se ainda vale, lance de novo.` };
    // Um envio anterior tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o que chegou.
    if (repetido && !igual(lancamento, novo)) {
      return { lancamento, falha: `O primeiro envio já tinha chegado, e o que mudou depois não foi gravado. Ficou: ${lancamentoEmTexto(lancamento)}${semFoto} Se estiver errado, anule e lance de novo.` };
    }
    if (!foto) return { lancamento, falha: null };
    try {
      const guardado = await guardarComprovante(lancamento.id, foto);
      return { lancamento: guardado.lancamento, falha: guardado.repetido ? `A ${nome} foi lançada, mas já tinha uma foto, que não foi trocada. Confira se é a certa.` : null };
    } catch (err) {
      return { lancamento, falha: podeTerGravado(err) ? `A ${nome} foi lançada, mas a foto pode não ter sido enviada. Confira no lançamento.` : `A ${nome} foi lançada, mas a foto não foi enviada.` };
    }
  }

  // `null`: a falha é o único aviso.
  function avisoDe({ lancamento, falha }: Feito): string | null {
    if (!falha) return `${NOME_DO_TIPO[lancamento.tipo]} lançada: ${reais(lancamento.valorCentavos)}.`;
    avisarFalha(falha);
    return null;
  }
  const lancar = () =>
    dados &&
    void gravar({
      acao: () => enviar(dados, comprovante.escolhida?.foto),
      aviso: avisoDe,
      avisoDeFora: avisoDe,
      irPara: ({ lancamento, falha }) => (falha ? verLancamento(lancamento.id) : LANCAMENTOS),
      sujeito: `A ${TIPO_NA_FRASE[dados.tipo]} de ${reais(dados.valorCentavos)}`,
      feito: 'lançada',
    });

  const pergunta = dados ? `Lançar ${NOME_DO_TIPO[dados.tipo].toLowerCase()} de ${reais(dados.valorCentavos)} ${nomeDoSocio ? `para ${nomeDoSocio}` : `em ${nomeDaCategoria}`}?` : '';
  const quando = dados && (dados.tipo === 'despesa' ? `${diaMesEAno(dados.data)}. ${dados.pagoEm ? pagaEm(dados.pagoEm, dados.metodo) : 'Fica a pagar'}.` : `${diaMesEAno(dados.data)}${emMetodo(dados.metodo)}.`);
  return (
    <>
      <div className={styles.tela}>
        <Opcoes
          ref={grupoDoTipo}
          titulo="O que é"
          name="tipo"
          opcoes={NOME_DO_TIPO}
          escolhida={tipo}
          onEscolher={(qual) => {
            // O que era do outro tipo não vale para este.
            mudar({ tipo: qual, categoriaId: '', socioId: '', pago: null, pagoEm: hoje, metodo: null });
            setConferiu(false);
            setReclamar(false);
          }}
          erro={erroDe('tipo', 'tipo')}
        />
        {tipo && (
          <>
            {tipo === 'receita_avulsa' && <p>{AVISO_DA_RECEITA}</p>}
            <CampoDeDinheiro
              ref={campoValor}
              rotulo="Valor, em R$"
              name="valor"
              linha={{ texto: '' }}
              linhas={[]}
              erros={Object.values(ERROS_DO_VALOR)}
              erro={(reclamar ? falta.valor : undefined) ?? daApi('valorCentavos')}
              value={valor}
              onChange={(event) => {
                mudar({ valor: event.target.value });
                setReclamar(false);
              }}
              onBlur={() => {
                const lido = lerValor(valor);
                if ('centavos' in lido) setDigitado((atual) => ({ ...atual, valor: mostrarPreco(lido.centavos) }));
                else if (valor.trim() !== '') setReclamar(true);
              }}
            />
            {tipo === 'retirada' ? (
              <Selecao ref={campoSocio} rotulo="Quem retirou" name="socio" value={socioId} onChange={(event) => mudar({ socioId: event.target.value })} erro={erroDe('socio', 'socioId')}>
                <option value="" disabled>
                  Escolha
                </option>
                {socios.map(({ id, nome }) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
              </Selecao>
            ) : (
              <div className={styles.secao}>
                <Selecao ref={campoCategoria} rotulo="Categoria" name="categoria" value={categoriaId} onChange={(event) => mudar({ categoriaId: event.target.value })} erro={erroDe('categoria', 'categoriaId')}>
                  <option value="" disabled>
                    Escolha
                  </option>
                  {categorias
                    .filter((uma) => uma.tipo === tipo)
                    .map(({ id, nome }) => (
                      <option key={id} value={id}>
                        {nome}
                      </option>
                    ))}
                </Selecao>
                {tipo === 'despesa' && <AvisoReservado textos={[AVISO_DA_COMPRA]} normal="" aviso={categorias.find(({ id }) => id === categoriaId)?.nome === COMPRA ? AVISO_DA_COMPRA : null} />}
              </div>
            )}
            <Campo ref={campoData} rotulo="Data" name="data" type="date" max={hoje} value={data} onChange={(event) => mudar({ data: event.target.value })} erro={erroDe('data', 'data')} />
            {tipo === 'despesa' && (
              <Opcoes
                ref={grupoDoPago}
                titulo="Já foi pago?"
                name="pago"
                opcoes={SIM_OU_NAO}
                escolhida={pago}
                onEscolher={(qual) => mudar({ pago: qual, pagoEm: hoje, metodo: null })}
                erro={conferiu ? falta.pago : undefined}
              />
            )}
            {pago === 'sim' && (
              <Campo ref={campoPagoEm} rotulo="Quando pagou" name="pagoEm" type="date" max={hoje} value={pagoEm} onChange={(event) => mudar({ pagoEm: event.target.value })} erro={erroDe('pagoEm', 'pagoEm')} />
            )}
            {(tipo !== 'despesa' || pago === 'sim') && (
              <Opcoes opcional titulo={COMO[tipo]} name="metodo" opcoes={METODOS} escolhida={metodo} onEscolher={(qual) => mudar({ metodo: qual })} erro={daApi('metodo')} />
            )}
            <Campo rotulo="Descrição (opcional)" name="descricao" autoComplete="off" maxLength={200} value={descricao} onChange={(event) => mudar({ descricao: event.target.value })} erro={daApi('descricao')} />
            <EscolherComprovante comprovante={comprovante} travado={enviando} />
          </>
        )}
      </div>
      <AcaoDaTela>
        <Confirmacao
          gatilho="Lançar"
          variante="principal"
          pergunta={pergunta}
          explicacao={[quando, comprovante.escolhida && 'Com a foto do comprovante.'].filter(Boolean).join(' ')}
          acao="Lançar"
          // Lançar agora deixaria de fora a foto que ainda está abrindo.
          enviando={enviando || comprovante.abrindo}
          erro={erro?.message}
          onAbrir={abrirPergunta}
          onConfirmar={lancar}
        />
      </AcaoDaTela>
    </>
  );
}

export default function LancarNoFinanceiro() {
  return <Consulta consulta={useOpcoesDoFinanceiro()} avisarAntiga={false}>{(opcoes) => <Formulario opcoes={opcoes} />}</Consulta>;
}

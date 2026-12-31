'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import CampoDeDinheiro from '@/components/CampoDeDinheiro';
import Confirmacao from '@/components/Confirmacao';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Marcar from '@/components/ui/Marcar';
import { MUDA_COM_FORNECEDOR } from '@/lib/cadastros';
import { contaEmTexto, METODOS, podeTerGravado, textoSemPreco, useMesDaConta, valorEmMetodo } from '@/lib/contaDoFornecedor';
import { diaMesEAno } from '@/lib/datas';
import { ERROS_DO_PRECO, lerPreco, mostrarPreco, reais } from '@/lib/dinheiro';
import { FalhaParcial, useGravacao } from '@/lib/envio';
import { recusou } from '@/lib/fila';
import { useFalhas } from '@/lib/memoria';
import { verFornecedor } from '@/lib/telas';
import { ApiRequestError, pagarFornecedor, semResposta } from '@/services/api';
import type { ContaDoFornecedor, MetodoAoFornecedor, NovoPagamentoAoFornecedor, PagamentoAoFornecedor } from '@/types/api';
import styles from '../Fornecedor.module.css';
import { AbrirConta, FornecedorNaoEncontrado, useContaAoAbrir } from '../Partes';

const VALOR_MAXIMO = 99_999_999;
const FORA_DO_LIMITE = 'Use um valor de R$ 0,01 a R$ 999.999,99.';
const ERROS_DO_VALOR = { ...ERROS_DO_PRECO, vazio: 'Digite o valor.', maximo: FORA_DO_LIMITE };
const SEM_METODO = 'Escolha Pix, dinheiro, cartão ou cheque.';
const NAO_REPETE = 'Tente de novo: não vai lançar duas vezes.';
const PODE_TER_IDO = 'O primeiro envio pode já ter sido lançado. Volte e confira a conta antes de lançar de novo.';

type Dados = Omit<NovoPagamentoAoFornecedor, 'id'>;

function lerValor(texto: string) {
  const lido = lerPreco(texto, VALOR_MAXIMO, ERROS_DO_VALOR);
  return 'centavos' in lido && lido.centavos === 0 ? { erro: FORA_DO_LIMITE } : lido;
}

// O que acontece com a conta se este valor for pago.
function depoisDePagar(falta: number, centavos: number): string {
  const resto = falta - centavos;
  if (resto === 0) return 'Paga tudo.';
  return resto > 0 ? `Ainda vai faltar ${reais(resto)}.` : `Vai ficar adiantado ${reais(-resto)}.`;
}

// "R$ 450,00 em Pix, pago em 30/12/2026"
const emTexto = (pagamento: Dados) => `${valorEmMetodo(pagamento)}, pago em ${diaMesEAno(pagamento.pagoEm)}`;

function textoDosMesmos(noDia: PagamentoAoFornecedor[] | undefined): string {
  if (!noDia) return 'Não deu para ver se já há pagamento neste dia.';
  const valem = noDia.map(({ valorCentavos }) => reais(valorCentavos));
  if (valem.length === 0) return '';
  return valem.length === 1 ? `Já há um pagamento de ${valem[0]} neste dia.` : `Já há ${valem.length} pagamentos neste dia: ${valem.slice(0, -1).join('; ')} e ${valem.at(-1)}.`;
}

function FormularioDePagar({ conta }: { conta: ContaDoFornecedor }) {
  const { hoje, fornecedor: { id, nome }, faltaPagarCentavos: falta, semPreco } = conta;
  const client = useQueryClient();
  const { avisarFalha } = useFalhas();
  const [, mudarMes] = useMesDaConta(id);
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verFornecedor(id), muda: MUDA_COM_FORNECEDOR });
  const [valor, setValor] = useState('');
  const [reclamar, setReclamar] = useState(false);
  const [metodo, setMetodo] = useState<MetodoAoFornecedor | null>(null);
  const [pagoEm, setPagoEm] = useState(hoje);
  const [conferiu, setConferiu] = useState(false);
  // O texto da pergunta é o de quando ela abriu: o que chegasse depois moveria os botões dela.
  const [mesmos, setMesmos] = useState('');
  const campoValor = useRef<HTMLInputElement>(null);
  const campoData = useRef<HTMLInputElement>(null);
  const grupo = useRef<HTMLFieldSetElement>(null);
  const idDoGrupo = useId();
  // O mesmo `id` até ser gravado: reenviar depois de uma resposta perdida não lança duas vezes.
  const envio = useRef<string | null>(null);
  // Um envio deste `id` ficou sem resposta certa. Só uma recusa da API desfaz a dúvida.
  const naDuvida = useRef(false);

  // Os pagamentos do dia escolhido, quando ele é de outro mês.
  const mesDoDia = pagoEm.slice(0, 7);
  const deOutroMes = useContaAoAbrir(id, pagoEm !== '' && mesDoDia !== conta.mes ? mesDoDia : null);
  const pagamentosDoMes = mesDoDia === conta.mes ? conta.pagamentos : deOutroMes.data?.pagamentos;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo. Com a pergunta aberta, o erro também está nela, e o foco fica lá.
  const erroDaData = erro?.field === 'pagoEm' ? erro.message : conferiu && pagoEm === '' ? 'Escolha a data.' : undefined;
  useEffect(() => {
    if (conferiu && pagoEm === '') campoData.current?.focus();
  }, [conferiu, pagoEm]);

  const lido = lerValor(valor);
  const dados: Dados | null = 'centavos' in lido && metodo && pagoEm ? { valorCentavos: lido.centavos, metodo, pagoEm } : null;

  function abrirPergunta() {
    limparErro();
    setConferiu(false);
    if ('erro' in lido) {
      setReclamar(true);
      campoValor.current?.focus();
      return false;
    }
    if (!dados) {
      setConferiu(true);
      if (!metodo) grupo.current?.focus();
      return false;
    }
    setMesmos(textoDosMesmos(pagamentosDoMes?.filter((p) => p.pagoEm === pagoEm && !p.estorno)));
    return true;
  }

  // Devolve o que foi lançado. `null` quando já há outro aviso.
  async function enviar(novo: Dados): Promise<PagamentoAoFornecedor | null> {
    envio.current ??= crypto.randomUUID();
    try {
      const { pagamento, repetido } = await pagarFornecedor(id, { id: envio.current, ...novo });
      // Volta no mês em que ele aparece.
      const mesDele = pagamento.pagoEm.slice(0, 7);
      mudarMes(mesDele === hoje.slice(0, 7) ? '' : mesDele);
      if (pagamento.estorno) {
        avisarFalha(`O pagamento já tinha chegado e foi estornado: ${emTexto(pagamento)}. Se ainda vale, lance de novo.`);
        return null;
      }
      // Um envio anterior tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o que chegou.
      const igual = pagamento.valorCentavos === novo.valorCentavos && pagamento.metodo === novo.metodo && pagamento.pagoEm === novo.pagoEm;
      if (!repetido || igual) return pagamento;
      avisarFalha(`O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado. Ficou: ${emTexto(pagamento)}. Se estiver errado, estorne e lance de novo.`);
      return null;
    } catch (err) {
      if (podeTerGravado(err)) {
        naDuvida.current = true;
        for (const queryKey of MUDA_COM_FORNECEDOR) void client.invalidateQueries({ queryKey });
        const { code, status } = err;
        throw new FalhaParcial(
          { code, status, message: `${semResposta(err) ? 'Sem resposta.' : 'Algo deu errado.'} ${NAO_REPETE}` },
          `Sem resposta do sistema. O pagamento de ${reais(novo.valorCentavos)} para ${nome} pode ter sido lançado. Confira na conta dele.`
        );
      }
      if (err instanceof ApiRequestError && err.code === 'ID_JA_USADO') {
        // Outro `id` aqui poderia repetir o pagamento que ficou sem resposta.
        if (naDuvida.current) throw new ApiRequestError({ code: err.code, status: err.status, message: PODE_TER_IDO });
        envio.current = null;
      }
      if (recusou(err)) naDuvida.current = false;
      throw err;
    }
  }

  const lancar = () =>
    dados &&
    void gravar({
      acao: () => enviar(dados),
      aviso: (pagamento) => pagamento && `Pagamento lançado: ${reais(pagamento.valorCentavos)}.`,
      avisoDeFora: (pagamento) => (pagamento ? `Pagamento lançado: ${reais(pagamento.valorCentavos)}, para ${nome}.` : `Confira o pagamento na conta de ${nome}.`),
      sujeito: `O pagamento de ${reais(dados.valorCentavos)} para ${nome}`,
      feito: 'lançado',
    });

  const semMetodo = conferiu && !metodo;
  return (
    <>
      <div className={styles.tela}>
        <div className={styles.dados}>
          <h2 className={styles.titulo}>{nome}</h2>
          <p>{contaEmTexto(conta)}</p>
          {semPreco > 0 && <p>{textoSemPreco(semPreco)}</p>}
        </div>
        {falta > 0 && falta <= VALOR_MAXIMO && (
          <Button
            variant="secundaria"
            onClick={() => {
              setValor(mostrarPreco(falta));
              setReclamar(false);
              limparErro();
            }}
          >
            {`Usar ${reais(falta)}`}
          </Button>
        )}
        <CampoDeDinheiro
          ref={campoValor}
          rotulo="Valor pago, em R$"
          name="valor"
          linha={{ texto: 'centavos' in lido ? depoisDePagar(falta, lido.centavos) : '' }}
          linhas={[{ texto: depoisDePagar(falta, VALOR_MAXIMO) }, { texto: depoisDePagar(falta, 1) }]}
          erros={Object.values(ERROS_DO_VALOR)}
          erro={reclamar && 'erro' in lido ? lido.erro : undefined}
          value={valor}
          onChange={(event) => {
            setValor(event.target.value);
            setReclamar(false);
            limparErro();
          }}
          onBlur={() => {
            if ('centavos' in lido) setValor(mostrarPreco(lido.centavos));
            else if (valor.trim() !== '') setReclamar(true);
          }}
        />
        <fieldset ref={grupo} tabIndex={-1} className={styles.metodos} aria-describedby={semMetodo ? idDoGrupo : undefined}>
          <legend>Como pagou</legend>
          <div className={styles.opcoes}>
            {(Object.keys(METODOS) as MetodoAoFornecedor[]).map((qual) => (
              <Marcar
                key={qual}
                type="radio"
                name="metodo"
                rotulo={METODOS[qual]}
                checked={metodo === qual}
                onChange={() => {
                  setMetodo(qual);
                  limparErro();
                }}
              />
            ))}
          </div>
          {semMetodo && <ErroDoCampo id={idDoGrupo}>{SEM_METODO}</ErroDoCampo>}
        </fieldset>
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
          erro={erroDaData}
        />
      </div>
      <AcaoDaTela>
        <Confirmacao
          gatilho="Lançar pagamento"
          variante="principal"
          pergunta={dados ? `Lançar ${valorEmMetodo(dados)} para ${nome}?` : ''}
          explicacao={[`Pago em ${diaMesEAno(pagoEm)}.`, mesmos].filter(Boolean).join(' ')}
          acao="Lançar"
          enviando={enviando}
          erro={erro?.message}
          onAbrir={abrirPergunta}
          onConfirmar={lancar}
        />
      </AcaoDaTela>
    </>
  );
}

export default function LancarPagamento() {
  const id = useSearchParams().get('fornecedor');
  if (!id) return <FornecedorNaoEncontrado />;
  return (
    <AbrirConta key={id} id={id} mes="">
      {(conta) => <FormularioDePagar conta={conta} />}
    </AbrirConta>
  );
}

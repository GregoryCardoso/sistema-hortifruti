'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import CampoDeDinheiro from '@/components/CampoDeDinheiro';
import Confirmacao from '@/components/Confirmacao';
import Button from '@/components/ui/Button';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Marcar from '@/components/ui/Marcar';
import { ERROS_DO_PRECO, lerPreco, mostrarPreco, reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { useFalhas } from '@/lib/memoria';
import { dividir, divisaoEmTexto, mesmaDivisao, METODOS, MUDA_COM_PAGAMENTO, somar, valorEm } from '@/lib/recebimentos';
import { RECEBER, telaDoCredito } from '@/lib/telas';
import { useUmaVez } from '@/lib/umaVez';
import { lancarPagamento } from '@/services/api';
import type { AReceber, Metodo, PagamentoFeito } from '@/types/api';
import styles from '../../mais/fornecedores/Fornecedor.module.css';
import { SECUNDARIA } from '../../notas/PartesDaNota';
import { AbrirCliente, erroDasMarcas, EscolherNotas, saldoMudou, SeMudou, useNotasMarcadas } from '../EscolherNotas';

const VALOR_MAXIMO = 99_999_999;
const FORA_DO_LIMITE = 'Use um valor de R$ 0,01 a R$ 999.999,99.';
const ERROS_DO_VALOR = { ...ERROS_DO_PRECO, vazio: 'Digite o valor.', maximo: FORA_DO_LIMITE };

function lerValor(texto: string) {
  const lido = lerPreco(texto, VALOR_MAXIMO, ERROS_DO_VALOR);
  return 'centavos' in lido && lido.centavos === 0 ? { erro: FORA_DO_LIMITE } : lido;
}

const textoDaSobra = (sobra: number, falta: number) =>
  sobra > 0 ? `Vai sobrar ${reais(sobra)}, que fica de crédito.` : falta > 0 ? `Ainda vai faltar ${reais(falta)} destas notas.` : 'Paga as notas marcadas.';

type Props = { cliente: AReceber; deOnde: string | null; buscarDeNovo: () => Promise<void> };

function FormularioDeReceber({ cliente: { id: clienteId, nome, notas, saldoCentavos, creditoCentavos }, deOnde, buscarDeNovo }: Props) {
  const { avisarFalha } = useFalhas();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: RECEBER, muda: MUDA_COM_PAGAMENTO });
  const umaVez = useUmaVez(MUDA_COM_PAGAMENTO);
  const { marcadas, marcar } = useNotasMarcadas(notas, deOnde);
  const [valor, setValor] = useState('');
  const [reclamar, setReclamar] = useState(false);
  const [metodo, setMetodo] = useState<Metodo | null>(null);
  const [erroNasNotas, setErroNasNotas] = useState('');
  const [faltaMetodo, setFaltaMetodo] = useState(false);
  const mudanca = useRef<HTMLDivElement>(null);
  const grupoDasNotas = useRef<HTMLFieldSetElement>(null);
  const campoValor = useRef<HTMLInputElement>(null);
  const grupo = useRef<HTMLFieldSetElement>(null);
  const idDoGrupo = useId();

  const lido = lerValor(valor);
  const centavos = 'centavos' in lido ? lido.centavos : 0;
  const totalDasMarcadas = somar(marcadas);
  const { partes, sobraCentavos } = dividir(centavos, marcadas);
  const divisao = marcadas.flatMap(({ id, numero }) => (partes.has(id) ? [{ numero, valorCentavos: partes.get(id)! }] : []));

  function mudou() {
    setErroNasNotas('');
    setFaltaMetodo(false);
    limparErro();
  }

  function abrirPergunta() {
    // Com o saldo antigo, a API recusaria de novo: primeiro, ver como ficou.
    if (saldoMudou(erro)) {
      mudanca.current?.focus();
      return false;
    }
    mudou();
    const nasNotas = erroDasMarcas(marcadas);
    if (nasNotas) {
      setErroNasNotas(nasNotas);
      grupoDasNotas.current?.focus();
      return false;
    }
    if ('erro' in lido) {
      setReclamar(true);
      campoValor.current?.focus();
      return false;
    }
    if (!metodo) {
      setFaltaMetodo(true);
      grupo.current?.focus();
      return false;
    }
    return true;
  }

  // Devolve o que foi lançado. `null` quando já há outro aviso.
  async function enviar(como: Metodo): Promise<PagamentoFeito | null> {
    const { pagamento, repetido } = await umaVez(
      (id) => lancarPagamento({ id, clienteId, valorCentavos: centavos, metodo: como, notas: marcadas.map((nota) => ({ id: nota.id, saldoVistoCentavos: nota.saldoCentavos })) }),
      {
        naTela: 'Tente de novo: não vai lançar duas vezes.',
        fora: `Sem resposta do sistema. O pagamento de ${reais(centavos)} de ${nome} pode ter sido lançado. Confira em Recebidos.`,
        ja: 'O primeiro envio pode já ter sido lançado. Confira em Recebidos antes de lançar de novo.',
      }
    );
    // Um envio anterior tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o que chegou.
    if (!repetido || (pagamento.valorCentavos === centavos && pagamento.metodo === como && mesmaDivisao(pagamento.notas, divisao))) return pagamento;
    avisarFalha(`O primeiro envio já tinha chegado. Ficou ${valorEm(pagamento.valorCentavos, pagamento.metodo)}, de ${nome}. ${divisaoEmTexto(pagamento.notas)}`);
    return null;
  }

  const receber = () =>
    metodo &&
    void gravar({
      acao: () => enviar(metodo),
      aviso: (pagamento) => pagamento && `Recebido ${reais(pagamento.valorCentavos)} de ${nome}.`,
      avisoDeFora: (pagamento) => pagamento && `Recebido ${reais(pagamento.valorCentavos)} de ${nome}.`,
      sujeito: `O pagamento de ${reais(centavos)} de ${nome}`,
      feito: 'lançado',
    });

  const explicacao = [divisaoEmTexto(divisao), sobraCentavos > 0 && `Sobram ${reais(sobraCentavos)} de crédito.`, sobraCentavos > 0 && marcadas.length < notas.length && 'Ele ainda tem outra nota em aberto.'];
  return (
    <>
      <div className={styles.tela}>
        <div className={styles.dados}>
          <h2 className={styles.titulo}>{nome}</h2>
          <p>{`Em aberto ${reais(saldoCentavos)}`}</p>
          {!!creditoCentavos && <p>{`Crédito ${reais(creditoCentavos)}`}</p>}
        </div>
        {!!creditoCentavos && (
          <Link href={telaDoCredito(clienteId)} prefetch={false} className={SECUNDARIA}>
            Usar crédito
          </Link>
        )}
        <SeMudou ref={mudanca} erro={erro} buscar={async () => { await buscarDeNovo(); limparErro(); }} />
        <EscolherNotas ref={grupoDasNotas} erro={erroNasNotas} notas={notas} marcadas={marcadas} partes={partes} marcar={(ids) => { marcar(ids); mudou(); }} />
        <CampoDeDinheiro
          ref={campoValor}
          rotulo="Valor recebido, em R$"
          name="valor"
          linha={{ texto: centavos > 0 && marcadas.length > 0 ? textoDaSobra(sobraCentavos, totalDasMarcadas - centavos) : '' }}
          linhas={[{ texto: textoDaSobra(VALOR_MAXIMO, 0) }, { texto: textoDaSobra(0, VALOR_MAXIMO) }]}
          erros={Object.values(ERROS_DO_VALOR)}
          erro={reclamar && 'erro' in lido ? lido.erro : undefined}
          value={valor}
          onChange={(event) => {
            setValor(event.target.value);
            setReclamar(false);
            mudou();
          }}
          onBlur={() => {
            if ('centavos' in lido) setValor(mostrarPreco(lido.centavos));
            else if (valor.trim() !== '') setReclamar(true);
          }}
        />
        <Button
          variant="secundaria"
          disabled={totalDasMarcadas === 0 || totalDasMarcadas > VALOR_MAXIMO}
          onClick={() => {
            setValor(mostrarPreco(totalDasMarcadas));
            setReclamar(false);
            mudou();
          }}
        >
          {`Usar ${reais(totalDasMarcadas)}`}
        </Button>
        <fieldset ref={grupo} tabIndex={-1} className={styles.metodos} aria-describedby={faltaMetodo ? idDoGrupo : undefined}>
          <legend>Como pagou</legend>
          <div className={styles.opcoes}>
            {(Object.keys(METODOS) as Metodo[]).map((qual) => (
              <Marcar key={qual} type="radio" name="metodo" rotulo={METODOS[qual]} checked={metodo === qual} onChange={() => { setMetodo(qual); mudou(); }} />
            ))}
          </div>
          {faltaMetodo && <ErroDoCampo id={idDoGrupo}>Escolha como pagou.</ErroDoCampo>}
        </fieldset>
      </div>
      <AcaoDaTela>
        <Confirmacao
          gatilho="Lançar pagamento"
          variante="principal"
          pergunta={metodo ? `Lançar ${valorEm(centavos, metodo)} de ${nome}?` : ''}
          explicacao={explicacao.filter(Boolean).join(' ')}
          acao="Lançar"
          enviando={enviando}
          erro={erro?.message}
          onAbrir={abrirPergunta}
          onConfirmar={receber}
        />
      </AcaoDaTela>
    </>
  );
}

export default function ReceberDoCliente() {
  const busca = useSearchParams();
  const [id, nota] = [busca.get('id'), busca.get('nota')];
  return (
    <AbrirCliente key={`${id} ${nota}`} achar={(cliente) => (nota ? cliente.notas.some((uma) => uma.id === nota) : cliente.id === id)}>
      {(cliente, buscarDeNovo) => <FormularioDeReceber cliente={cliente} deOnde={nota} buscarDeNovo={buscarDeNovo} />}
    </AbrirCliente>
  );
}

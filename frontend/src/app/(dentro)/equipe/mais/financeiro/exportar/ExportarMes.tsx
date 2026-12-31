'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { useId, useMemo, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import AvisoReservado from '@/components/AvisoReservado';
import Consulta from '@/components/Consulta';
import Button from '@/components/ui/Button';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { baixar, comoArquivo, desistiu, podeEnviar, useExportacao } from '@/lib/exportar';
import { buscaDoPeriodo, usePeriodoNoEndereco, useResumo } from '@/lib/financeiro';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import { useFalhas } from '@/lib/memoria';
import { PRECOS_DA_COMPRA } from '@/lib/telas';
import type { Exportacao, ResumoFinanceiro } from '@/types/api';
import { SECUNDARIA } from '../../../notas/PartesDaNota';
import styles from '../../fornecedores/Fornecedor.module.css';
import EscolherMes from '../EscolherMes';
import { recusaDoPeriodo } from '../EscolherPeriodo';

const textoSemPreco = (n: number) => (n === 1 ? '1 lançamento da coleta sem preço ficou fora.' : `${n} lançamentos da coleta sem preço ficaram fora.`);
const NAO_CONFERIU = 'Não foi possível conferir se há lançamento da coleta sem preço.';
// Guardam o lugar do aviso, com letra de qualquer tamanho.
const AVISOS = [textoSemPreco(9999), NAO_CONFERIU];

// O número vem de outra consulta e pode chegar depois: o lugar do aviso já é dele, e o link está sempre à vista. "Baixar" não desce debaixo do dedo.
function SemPreco({ resumo: { data, error } }: { resumo: UseQueryResult<ResumoFinanceiro> }) {
  const quantos = data?.comprasSemPreco ?? 0;
  const aviso = quantos > 0 ? textoSemPreco(quantos) : error && !data ? NAO_CONFERIU : null;
  return (
    <div className={styles.secao}>
      <AvisoReservado textos={AVISOS} normal="Compra da coleta sem preço não entra nos arquivos." aviso={aviso} />
      <Link href={PRECOS_DA_COMPRA} prefetch={false} className={SECUNDARIA}>
        Pôr preços
      </Link>
    </div>
  );
}

// O toque só envia: o celular não deixa abrir o compartilhar se antes for preciso esperar o servidor.
function EnviarOsQuatro({ files }: { files: File[] }) {
  const { avisarFalha } = useFalhas();
  const [enviando, setEnviando] = useState(false);
  const aberto = useRef(false);
  async function enviar() {
    if (aberto.current) return;
    aberto.current = true;
    setEnviando(true);
    try {
      await navigator.share({ files });
    } catch (err) {
      if (!desistiu(err)) avisarFalha('Não foi possível enviar. Baixe os arquivos.');
    } finally {
      aberto.current = false;
      setEnviando(false);
    }
  }
  return (
    <Button loading={enviando} onClick={() => void enviar()}>
      Enviar os quatro
    </Button>
  );
}

function Arquivos({ exportacao: { mesAberto, arquivos } }: { exportacao: Exportacao }) {
  const id = useId();
  const files = useMemo(() => arquivos.map(comoArquivo), [arquivos]);
  return (
    <div className={styles.tela}>
      {mesAberto && <p className={styles.desativado}>Este mês ainda não terminou. Os números podem mudar.</p>}
      <p>Os arquivos têm nomes de clientes e valores. Envie só para quem precisa.</p>
      {arquivos.map(({ nome, titulo, linhas }, i) => (
        <section key={nome} aria-labelledby={`${id}-${i}`} className={styles.secao}>
          <div className={styles.total}>
            <h2 id={`${id}-${i}`} className={styles.titulo}>
              {titulo}
            </h2>
            <p>{`${linhas.toLocaleString('pt-BR')} ${linhas === 1 ? 'linha' : 'linhas'}`}</p>
          </div>
          {/* O primeiro é o de notas. O pago de um mês antigo muda quando o cliente paga. */}
          {i === 0 && <p className={styles.suave}>Pago, falta e situação são os de agora.</p>}
          <Button variant="secundaria" aria-label={`Baixar ${titulo}`} onClick={() => baixar(files[i])}>
            Baixar
          </Button>
        </section>
      ))}
      {podeEnviar(files) && (
        <AcaoDaTela>
          <EnviarOsQuatro files={files} />
        </AcaoDaTela>
      )}
    </div>
  );
}

export default function ExportarMes() {
  const [periodo, mudarPeriodo] = usePeriodoNoEndereco();
  // Sem mês no endereço, é o de quando a tela abriu: a virada do mês não troca os arquivos sozinha.
  const [aoAbrir] = useState(() => hojeEmSaoPaulo().slice(0, 7));
  const mes = (periodo.tipo === 'mes' && periodo.mes) || aoAbrir;
  const consulta = useExportacao(mes);
  const resumo = useResumo(buscaDoPeriodo({ tipo: 'mes', mes }));
  const recusa = consulta.data ? null : recusaDoPeriodo(consulta.error);
  return (
    <div className={styles.tela}>
      <EscolherMes mes={mes} mesDeHoje={(resumo.data?.hoje ?? hojeEmSaoPaulo()).slice(0, 7)} onMudar={(novo) => mudarPeriodo({ tipo: 'mes', mes: novo })} />
      {recusa ? (
        <div role="alert">
          <ErroDoCampo>{recusa.message}</ErroDoCampo>
        </div>
      ) : (
        <>
          <SemPreco key={`sem-preco-${mes}`} resumo={resumo} />
          {/* Outro mês, ainda carregando, não encurta a página rolada. Os botões só existem com os arquivos dele. */}
          <div ref={guardarLugarNoFim}>
            <div>
              <Consulta key={mes} consulta={consulta} textoAntiga="Não foi possível atualizar. Os arquivos podem estar antigos.">
                {(exportacao) => <Arquivos exportacao={exportacao} />}
              </Consulta>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

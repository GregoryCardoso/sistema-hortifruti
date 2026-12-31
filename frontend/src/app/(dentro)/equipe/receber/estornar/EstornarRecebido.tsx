'use client';

import { useSearchParams } from 'next/navigation';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { reais } from '@/lib/dinheiro';
import { FalhaParcial, useEnvio, useGravacao } from '@/lib/envio';
import { numeroDaNota } from '@/lib/pedidos';
import { MUDA_COM_PAGAMENTO, usePagamentoAoAbrir } from '@/lib/recebimentos';
import { verPagamento } from '@/lib/telas';
import { estornarPagamento, semResposta } from '@/services/api';
import type { PagamentoAberto } from '@/types/api';
import styles from '../../mais/fornecedores/Fornecedor.module.css';
import { CabecalhoDoPagamento, PagamentoNaoEncontrado, pagamentoSumiu } from '../pagamento/VerPagamento';

const PRONTOS = ['Valor errado', 'Cliente errado', 'Forma de pagamento errada', 'Lançado duas vezes', 'O dinheiro não caiu'];

function FormularioDeEstornar({ pagamento, buscarDeNovo }: { pagamento: PagamentoAberto; buscarDeNovo: () => Promise<void> }) {
  const { id, cliente, valorCentavos, sobraCentavos } = pagamento;
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verPagamento(id), muda: MUDA_COM_PAGAMENTO });
  const { escolha, grupo, campo, conferir } = useMotivo(erro, limparErro);
  const recarga = useEnvio();
  const ativas = pagamento.aplicacoes.filter(({ desfeitaEm }) => !desfeitaEm);
  const sujeito = `O pagamento de ${reais(valorCentavos)} de ${cliente}`;

  async function estornar(motivo: string) {
    try {
      await estornarPagamento(id, motivo, ativas.map((uma) => uma.id));
    } catch (err) {
      if (!podeTerGravado(err)) throw err;
      const { code, status } = err;
      throw new FalhaParcial(
        { code, status, message: `${semResposta(err) ? 'Sem resposta do sistema.' : 'Algo deu errado.'} Tente de novo: não vai estornar duas vezes.` },
        `Sem resposta do sistema. ${sujeito} pode ter sido estornado. Confira em Recebidos.`
      );
    }
  }

  function aoEnviar() {
    const motivo = conferir();
    if (motivo !== null) void gravar({ acao: () => estornar(motivo), aviso: 'Pagamento estornado.', sujeito, feito: 'estornado' });
  }

  const buscar = async () => {
    await buscarDeNovo();
    limparErro();
  };
  return (
    <Formulario
      erro={erro && !escolha.doCampo ? erro.message : undefined}
      saida={erro?.code === 'PAGAMENTO_MUDOU' && <VerComoFicou recarga={{ ...recarga, enviar: async (acao) => { await recarga.enviar(acao); recarga.liberar(); } }} buscar={buscar} />}
      botao="Estornar pagamento"
      botaoPreso
      enviando={enviando}
      onEnviar={aoEnviar}
    >
      <CabecalhoDoPagamento pagamento={pagamento} />
      <section className={styles.secao} aria-labelledby="voltam">
        <h2 id="voltam" className={styles.titulo}>
          Voltam a ficar em aberto
        </h2>
        <ul className={styles.linhas}>
          {ativas.map((uma) => (
            <li key={uma.id}>{`${numeroDaNota(uma.numero)}${uma.doCredito ? ', do crédito' : ''}: ${reais(uma.valorCentavos)}`}</li>
          ))}
        </ul>
        {sobraCentavos > 0 && <p>{`Também saem ${reais(sobraCentavos)} do crédito do cliente.`}</p>}
      </section>
      <p>O pagamento deixa de contar e continua na lista, como estornado. Não dá para desfazer.</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
      <p>O cliente vai ver este motivo.</p>
    </Formulario>
  );
}

function Aberto({ id }: { id: string }) {
  const consulta = usePagamentoAoAbrir(id);
  if (pagamentoSumiu(consulta.error)) return <PagamentoNaoEncontrado />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(pagamento) =>
        pagamento.estorno ? (
          <NaoEncontrado texto="Este pagamento já foi estornado." caminho={verPagamento(id)} acao="Ver pagamento" />
        ) : (
          <FormularioDeEstornar pagamento={pagamento} buscarDeNovo={async () => void (await consulta.refetch({ throwOnError: true }))} />
        )
      }
    </Consulta>
  );
}

export default function EstornarRecebido() {
  const id = useSearchParams().get('pagamento');
  return id ? <Aberto key={id} id={id} /> : <PagamentoNaoEncontrado />;
}

'use client';

import { useSearchParams } from 'next/navigation';
import { NaoEncontrado } from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { MUDA_COM_FORNECEDOR } from '@/lib/cadastros';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { reais } from '@/lib/dinheiro';
import { FalhaParcial, useGravacao } from '@/lib/envio';
import { verFornecedor } from '@/lib/telas';
import { estornarPagamentoAoFornecedor } from '@/services/api';
import type { ContaDoFornecedor, PagamentoAoFornecedor } from '@/types/api';
import styles from '../Fornecedor.module.css';
import { AbrirConta, FornecedorNaoEncontrado, textoDoPagamento } from '../Partes';

const PRONTOS = ['Valor errado', 'Fornecedor errado', 'Lançado duas vezes'];

function FormularioDeEstornar({ fornecedor: { id, nome }, pagamento }: Pick<ContaDoFornecedor, 'fornecedor'> & { pagamento: PagamentoAoFornecedor }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verFornecedor(id), muda: MUDA_COM_FORNECEDOR });
  const { escolha, grupo, campo, conferir } = useMotivo(erro, limparErro);
  const sujeito = `O pagamento de ${reais(pagamento.valorCentavos)} para ${nome}`;

  // Repetir não muda nada: vale o primeiro estorno.
  async function estornar(motivo: string) {
    try {
      await estornarPagamentoAoFornecedor(id, pagamento.id, motivo);
    } catch (err) {
      if (!podeTerGravado(err)) throw err;
      const { code, status, message } = err;
      throw new FalhaParcial({ code, status, message }, `Sem resposta do sistema. ${sujeito} pode ter sido estornado. Confira na conta dele.`);
    }
  }

  function aoEnviar() {
    const motivo = conferir();
    if (motivo !== null) void gravar({ acao: () => estornar(motivo), aviso: 'Pagamento estornado.', sujeito, feito: 'estornado' });
  }

  return (
    <Formulario erro={erro && !escolha.doCampo ? erro.message : undefined} botao="Estornar pagamento" enviando={enviando} onEnviar={aoEnviar}>
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{nome}</h2>
        <p>{textoDoPagamento(pagamento)}</p>
      </div>
      <p>Ele deixa de contar e continua na lista, como estornado.</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

function DoPagamento({ conta: { fornecedor, pagamentos }, id }: { conta: ContaDoFornecedor; id: string | null }) {
  const pagamento = pagamentos.find((p) => p.id === id);
  if (pagamento && !pagamento.estorno) return <FormularioDeEstornar fornecedor={fornecedor} pagamento={pagamento} />;
  return <NaoEncontrado texto={pagamento ? 'Este pagamento já foi estornado.' : 'Pagamento não encontrado.'} caminho={verFornecedor(fornecedor.id)} acao="Ver fornecedor" />;
}

export default function EstornarPagamento() {
  const busca = useSearchParams();
  const [fornecedor, pagamento, mes] = [busca.get('fornecedor'), busca.get('pagamento'), busca.get('mes') ?? ''];
  if (!fornecedor) return <FornecedorNaoEncontrado />;
  return (
    <AbrirConta key={`${fornecedor} ${pagamento}`} id={fornecedor} mes={mes}>
      {(conta) => <DoPagamento conta={conta} id={pagamento} />}
    </AbrirConta>
  );
}

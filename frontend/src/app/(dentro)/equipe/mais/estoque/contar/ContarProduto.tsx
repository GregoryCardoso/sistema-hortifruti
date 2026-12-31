'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Consulta from '@/components/Consulta';
import Formulario from '@/components/ui/Formulario';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { useGravacao } from '@/lib/envio';
import { MUDA_COM_CONTAGEM } from '@/lib/estoque';
import { useFalhas } from '@/lib/memoria';
import { perdaEmTexto as emTexto } from '@/lib/perdas';
import { useQuemEntrou } from '@/lib/sessao';
import { ESTOQUE } from '@/lib/telas';
import { useUmaVez } from '@/lib/umaVez';
import { contarProduto, verEstoque, verOpcoesDaColeta } from '@/services/api';
import type { OpcoesDaColeta } from '@/types/api';
import { paraEnviar, produtoDoEndereco, type Escolhido } from '../../../coleta/lancar/produto';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from '../../../coleta/lancar/ProdutoEscolhido';
import styles from '../Estoque.module.css';

const Antes = () => <p className={styles.aviso}>Antes de contar, lance a coleta que já está no galpão e marque as notas que já saíram. Senão, elas entram na conta de novo.</p>;

function FormularioDeContar({ opcoes, inicial }: { opcoes: OpcoesDaColeta; inicial: Escolhido | null }) {
  const { avisarFalha } = useFalhas();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: ESTOQUE, muda: MUDA_COM_CONTAGEM });
  const umaVez = useUmaVez(MUDA_COM_CONTAGEM);
  const { campos, ...escolha } = useProdutoEscolhido(opcoes, inicial, limparErro);
  const { produto, quantidade } = escolha;

  // Devolve o que foi contado, em texto. `null` quando já há outro aviso.
  async function enviar(certo: Escolhido, quanto: number): Promise<string | null> {
    const { contagem, repetido } = await umaVez((id) => contarProduto({ id, quantidade: quanto, ...paraEnviar(certo) }), {
      naTela: 'Tente de novo: não vai contar duas vezes.',
      fora: `Sem resposta do sistema. A contagem de ${certo.nome} pode ter sido gravada. Confira em Estoque.`,
      ja: 'Não dá para saber se a contagem foi gravada. Confira em Estoque antes de contar de novo.',
    });
    // O primeiro envio tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o primeiro.
    const igual = contagem.quantidade === quanto && contagem.nome === certo.nome && contagem.unidade === certo.unidade && contagem.conteudo === certo.conteudo;
    if (!repetido || igual) return emTexto(contagem);
    avisarFalha(`O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado. Ficou: ${emTexto(contagem)}. Se estiver errado, conte de novo.`);
    return null;
  }

  function aoEnviar() {
    if (!escolha.conferir() || !produto || quantidade === undefined) return;
    void gravar({
      acao: () => enviar(produto, quantidade),
      aviso: (texto) => texto && `Contado: ${texto}.`,
      avisoDeFora: (texto) => (texto ? `Contado: ${texto}.` : undefined),
      sujeito: `A contagem de ${produto.nome}`,
      feito: 'gravada',
    });
  }

  if (escolha.escolhendo) {
    return (
      <div className={styles.tela}>
        <Antes />
        <BuscaDoProduto escolha={escolha} />
      </div>
    );
  }
  return (
    <Formulario erro={erro?.message} botao="Salvar contagem" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <Antes />
      <DadosDoProduto escolha={escolha} titulo={campos.titulo} campoNome={campos.campoNome} campoUnidade={campos.campoUnidade} />
      <QuantoDoProduto escolha={escolha} campo={campos.campoQuantidade} aceitaZero />
    </Formulario>
  );
}

// O que está no estoque e já saiu do catálogo, ou da lista de unidades, também se conta: vem da própria linha.
async function produtoDoEstoque({ unidades }: OpcoesDaColeta, busca: URLSearchParams, signal: AbortSignal): Promise<Escolhido | null> {
  const [id, nome, unidadeId] = [busca.get('produto'), busca.get('nome'), busca.get('unidade')];
  if (!id && !(nome && unidadeId)) return null;
  const linha = (await verEstoque(signal)).linhas.find((l) => (id ? l.tipo === 'produto' && l.id === id : l.tipo === 'escrito' && l.nome === nome && l.unidadeId === unidadeId));
  if (!linha) return null;
  // Sem a unidade na lista, não se sabe se aceita quebrada: quem recusa é a API.
  const aceitaFracao = unidades.find((u) => u.id === linha.unidadeId)?.aceitaFracao ?? true;
  return { nome: linha.nome, unidade: linha.unidade, conteudo: linha.conteudo, aceitaFracao, ...(linha.tipo === 'produto' ? { produtoUnidadeId: linha.id } : { unidadeId: linha.unidadeId }) };
}

async function buscarParaContar(busca: URLSearchParams, signal: AbortSignal) {
  const opcoes = await verOpcoesDaColeta(signal);
  return { opcoes, inicial: produtoDoEndereco(opcoes, busca) ?? (await produtoDoEstoque(opcoes, busca, signal)) };
}

function Tela({ usuarioId, busca }: { usuarioId: string; busca: URLSearchParams }) {
  // Busca ao abrir e nunca com o formulário aberto, como em Lançar perda. Contar já exige internet.
  const consulta = useQuery({ queryKey: ['opcoes-da-contagem', usuarioId, String(busca)], queryFn: ({ signal }) => buscarParaContar(busca, signal), ...SO_AO_ABRIR });
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {({ opcoes, inicial }) => <FormularioDeContar opcoes={opcoes} inicial={inicial} />}
    </Consulta>
  );
}

export default function ContarProduto() {
  const { usuario } = useQuemEntrou();
  const busca = useSearchParams();
  return usuario ? <Tela key={`${usuario.id} ${busca}`} usuarioId={usuario.id} busca={busca} /> : null;
}

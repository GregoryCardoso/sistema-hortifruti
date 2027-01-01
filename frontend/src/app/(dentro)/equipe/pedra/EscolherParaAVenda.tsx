import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import CampoDePreco from '@/components/CampoDePreco';
import Consulta from '@/components/Consulta';
import Formulario from '@/components/ui/Formulario';
import { useOpcoesDaColeta } from '@/lib/coleta';
import { lerPreco, mostrarPreco } from '@/lib/dinheiro';
import type { ItemDaVenda } from '@/lib/pedra';
import { subtotal } from '@/lib/quantidade';
import { useQuemEntrou } from '@/lib/sessao';
import type { OpcoesDaColeta } from '@/types/api';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from '../coleta/lancar/ProdutoEscolhido';

const SEM_TOTAL = 'Diga quanto e o preço para ver o total.';
const semErro = () => {};

// `volta` é a tela da venda que recebe o produto.
type Props = { volta: string; onAdicionar: (item: ItemDaVenda) => void };

function FormularioDoProduto({ opcoes: deAgora, volta, onAdicionar }: Props & { opcoes: OpcoesDaColeta }) {
  const router = useRouter();
  // As de quando a tela abriu: a lista nunca muda debaixo do dedo.
  const [opcoes] = useState(deAgora);
  const [preco, setPreco] = useState('');
  const [reclamar, setReclamar] = useState(false);
  const campoPreco = useRef<HTMLInputElement>(null);
  const adicionou = useRef(false);
  // O preço é de 1 unidade deste produto: não passa para outro.
  const { campos, ...escolhido } = useProdutoEscolhido(opcoes, null, semErro, () => {
    setPreco('');
    setReclamar(false);
  });
  // Trocar o produto já tira a quantidade. Aqui, a unidade também: 10 Kg não são 10 Caixas.
  const escolha = {
    ...escolhido,
    mudarUnidade: (unidadeId: string) => {
      escolhido.mudarUnidade(unidadeId);
      escolhido.mudarQuantidade(undefined);
    },
  };
  const { produto, quantidade } = escolha;
  const lido = lerPreco(preco);

  function aoEnviar() {
    if (adicionou.current || !escolha.conferir() || !produto || quantidade === undefined) return;
    if ('erro' in lido) {
      setReclamar(true);
      return campoPreco.current?.focus();
    }
    // O segundo toque, antes de a tela trocar, poria o produto duas vezes.
    adicionou.current = true;
    const { nome, unidade, conteudo } = produto;
    const qual = 'produtoUnidadeId' in produto ? { produtoUnidadeId: produto.produtoUnidadeId } : { unidadeId: produto.unidadeId };
    onAdicionar({ chave: crypto.randomUUID(), nome, unidade, conteudo, quantidade, precoCentavos: lido.centavos, ...qual });
    router.replace(volta);
  }

  if (escolha.escolhendo) return <BuscaDoProduto escolha={escolha} />;
  return (
    <Formulario botao="Adicionar" botaoPreso enviando={false} onEnviar={aoEnviar}>
      <DadosDoProduto escolha={escolha} titulo={campos.titulo} campoNome={campos.campoNome} campoUnidade={campos.campoUnidade} />
      <QuantoDoProduto escolha={escolha} campo={campos.campoQuantidade} />
      <CampoDePreco
        ref={campoPreco}
        rotulo={`Preço de 1 ${produto?.unidade ?? 'unidade'}, em R$`}
        name="preco"
        total={'centavos' in lido && quantidade !== undefined ? subtotal(quantidade, lido.centavos) : null}
        vazio={SEM_TOTAL}
        value={preco}
        erro={reclamar && 'erro' in lido ? lido.erro : undefined}
        onChange={(event) => {
          setPreco(event.target.value);
          setReclamar(false);
        }}
        onBlur={() => {
          if ('centavos' in lido) setPreco(mostrarPreco(lido.centavos));
          else if (preco.trim() !== '') setReclamar(true);
        }}
      />
    </Formulario>
  );
}

function Tela({ usuarioId, ...venda }: Props & { usuarioId: string }) {
  const consulta = useOpcoesDaColeta(usuarioId);
  return (
    <Consulta consulta={consulta} avisarAntiga={false} textoSemInternet="Sem internet. Abra Venda na pedra uma vez com internet para poder vender com itens sem ela.">
      {(opcoes) => <FormularioDoProduto opcoes={opcoes} {...venda} />}
    </Consulta>
  );
}

// Um produto para uma venda na pedra: a que está em andamento ou a que está sendo corrigida.
export default function EscolherParaAVenda(props: Props) {
  const { usuario } = useQuemEntrou();
  return usuario ? <Tela key={usuario.id} usuarioId={usuario.id} {...props} /> : null;
}

'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import CampoDePreco from '@/components/CampoDePreco';
import Consulta from '@/components/Consulta';
import Formulario from '@/components/ui/Formulario';
import { useOpcoesDaColeta } from '@/lib/coleta';
import { lerPreco, mostrarPreco } from '@/lib/dinheiro';
import { useVendaGuardada } from '@/lib/pedra';
import { subtotal } from '@/lib/quantidade';
import { useQuemEntrou } from '@/lib/sessao';
import { PEDRA } from '@/lib/telas';
import type { OpcoesDaColeta } from '@/types/api';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from '../../coleta/lancar/ProdutoEscolhido';

const SEM_TOTAL = 'Diga quanto e o preço para ver o total.';
const semErro = () => {};

function FormularioDoProduto({ opcoes: deAgora }: { opcoes: OpcoesDaColeta }) {
  const router = useRouter();
  const [, guardar] = useVendaGuardada();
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
      escolhido.setQuantidade(undefined);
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
    const item = { chave: crypto.randomUUID(), nome, unidade, conteudo, quantidade, precoCentavos: lido.centavos, ...qual };
    guardar((venda) => ({ ...venda, modo: 'itens', itens: [...venda.itens, item] }));
    router.replace(PEDRA);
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

function Tela({ usuarioId }: { usuarioId: string }) {
  const consulta = useOpcoesDaColeta(usuarioId);
  return (
    <Consulta consulta={consulta} avisarAntiga={false} textoSemInternet="Sem internet. Abra Venda na pedra uma vez com internet para poder vender com itens sem ela.">
      {(opcoes) => <FormularioDoProduto opcoes={opcoes} />}
    </Consulta>
  );
}

export default function AdicionarProduto() {
  const { usuario } = useQuemEntrou();
  return usuario ? <Tela key={usuario.id} usuarioId={usuario.id} /> : null;
}

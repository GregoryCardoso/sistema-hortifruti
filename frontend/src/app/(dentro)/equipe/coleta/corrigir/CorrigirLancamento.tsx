'use client';

import { useEffect, useRef, useState } from 'react';
import Consulta from '@/components/Consulta';
import Formulario from '@/components/ui/Formulario';
import { fornecedoresDoDia, MUDA_COM_LANCAMENTO, useOpcoesDaColeta } from '@/lib/coleta';
import { useCorrecao } from '@/lib/correcao';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { useGravacao } from '@/lib/envio';
import { mostrarQuantidade } from '@/lib/quantidade';
import { COLETA, telaDeLancar } from '@/lib/telas';
import { corrigirLancamento } from '@/services/api';
import type { LancamentoGravado, OpcoesDaColeta, Usuario } from '@/types/api';
import OQueEra from '../../OQueEra';
import AbrirLancamento, { SemLancamento, type Visto } from '../AbrirLancamento';
import { textoDoLancamento } from '../Lancados';
import DeQuem, { type FornecedorEscolhido } from '../lancar/DeQuem';
import { comOGravado, daLinha, paraEnviar, type Escolhido } from '../lancar/produto';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from '../lancar/ProdutoEscolhido';

// "6 Caixa de Tomate, de João"
const emTexto = ({ quantidade, unidade, nome, fornecedor }: Pick<LancamentoGravado, 'quantidade' | 'unidade' | 'nome' | 'fornecedor'>) => `${mostrarQuantidade(quantidade)} ${unidade} de ${nome}, de ${fornecedor}`;

type Props = Visto & { usuario: Usuario; opcoes: OpcoesDaColeta; gravado: Escolhido };

function FormularioDeCorrigir({ usuario, opcoes: ativas, gravado, dia, linha, lancamento }: Props) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: COLETA, muda: MUDA_COM_LANCAMENTO });
  const corrigir = useCorrecao(lancamento.id, MUDA_COM_LANCAMENTO);
  // Sem o `id`, só a lista guardada no aparelho por uma versão anterior: não há dois fornecedores com o mesmo nome.
  const [original] = useState<FornecedorEscolhido | null>(() => {
    const nome = lancamento.fornecedor ?? '';
    return lancamento.fornecedorId ? { id: lancamento.fornecedorId, nome } : (ativas.fornecedores.find((f) => f.nome === nome) ?? null);
  });
  const opcoes = comOGravado(ativas, gravado, original);
  const { campos, ...escolha } = useProdutoEscolhido(opcoes, gravado, limparErro, undefined, lancamento.quantidade);
  const { produto, quantidade, conferiu } = escolha;
  const [fornecedor, setFornecedor] = useState(original);
  // O gravado primeiro, e depois os usados hoje.
  const [ultimos] = useState(() => [...new Set([...(original ? [original.id] : []), ...fornecedoresDoDia(usuario.id, hojeEmSaoPaulo())])]);
  const grupoDeQuem = useRef<HTMLFieldSetElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'fornecedorId') grupoDeQuem.current?.focus();
  }, [erro]);

  function aoEnviar() {
    if (!escolha.conferir() || !produto || quantidade === undefined) return;
    if (!fornecedor) return grupoDeQuem.current?.focus();
    const corpo = { pessoaId: usuario.id, fornecedorId: fornecedor.id, quantidade, ...paraEnviar(produto) };
    const sujeito = `A correção de ${emTexto({ ...lancamento, ...linha })}`;
    const texto = ({ certo }: { certo: boolean }) => (certo ? 'Lançamento corrigido.' : null);
    void gravar({
      acao: () =>
        corrigir<LancamentoGravado>({
          corpo, emTexto, sujeito,
          enviar: async (id) => {
            const { lancamento: novo, repetido } = await corrigirLancamento(lancamento.id, { id, ...corpo });
            return { gravado: novo, repetido };
          },
          anulado: ({ motivoAnulacao }) => motivoAnulacao !== null,
          igual: (novo) => novo.quantidade === quantidade && novo.fornecedor === fornecedor.nome && novo.nome === produto.nome && novo.unidade === produto.unidade && novo.conteudo === produto.conteudo,
        }),
      aviso: texto,
      avisoDeFora: texto,
      // No mesmo dia, e no produto que ficou.
      irPara: ({ gravado: novo }) => telaDeLancar({ lancamento: novo.id, dia }),
      sujeito,
      feito: 'salva',
    });
  }

  if (escolha.escolhendo) return <BuscaDoProduto escolha={escolha} />;
  const erroDoFornecedor = erro?.field === 'fornecedorId' ? erro.message : undefined;
  return (
    <Formulario erro={erro && !erroDoFornecedor ? erro.message : undefined} botao="Salvar correção" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <OQueEra texto={textoDoLancamento(lancamento, linha)} />
      <DadosDoProduto escolha={escolha} titulo={campos.titulo} campoNome={campos.campoNome} campoUnidade={campos.campoUnidade} />
      <QuantoDoProduto escolha={escolha} campo={campos.campoQuantidade} />
      <DeQuem
        ref={grupoDeQuem}
        fornecedores={opcoes.fornecedores}
        ultimos={ultimos}
        escolhido={fornecedor}
        onEscolher={(novo) => {
          setFornecedor(novo);
          limparErro();
        }}
        papel={usuario.papel}
        erro={erroDoFornecedor ?? (conferiu && !fornecedor ? 'Escolha o fornecedor.' : undefined)}
      />
      {usuario.papel === 'admin' && <p>Se mudar o fornecedor ou o produto, ponha o preço de novo em Preços da compra.</p>}
    </Formulario>
  );
}

function Corrigir({ usuario, ...visto }: Visto & { usuario: Usuario }) {
  const consulta = useOpcoesDaColeta(usuario.id);
  const gravado = daLinha(visto.linha);
  // A marcação de antes de existir fornecedor. A API também recusa.
  if (!gravado || visto.lancamento.fornecedor === null) return <SemLancamento texto="Este lançamento é antigo. Anule e lance de novo." />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(opcoes) => <FormularioDeCorrigir usuario={usuario} opcoes={opcoes} gravado={gravado} {...visto} />}
    </Consulta>
  );
}

export default function CorrigirLancamento() {
  return (
    <AbrirLancamento jaAnulado="Este lançamento já foi anulado ou corrigido." semPoder="Só quem lançou ou o dono pode corrigir.">
      {(visto, usuario) => <Corrigir usuario={usuario} {...visto} />}
    </AbrirLancamento>
  );
}

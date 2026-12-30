'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { mesmaLinha, useColeta } from '@/lib/coleta';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { lerPreco, mostrarPreco } from '@/lib/dinheiro';
import { emTexto, MUDA_COM_ENCOMENDA } from '@/lib/encomendas';
import { useGravacao } from '@/lib/envio';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import { useFalhas } from '@/lib/memoria';
import { mostrarQuantidade } from '@/lib/quantidade';
import { useQuemEntrou } from '@/lib/sessao';
import { ENCOMENDAS } from '@/lib/telas';
import { ApiRequestError, encomendar, semResposta, verOpcoesDaColeta } from '@/services/api';
import type { OpcoesDaColeta, Usuario } from '@/types/api';
import DeQuem, { type FornecedorEscolhido } from '../../../coleta/lancar/DeQuem';
import { paraEnviar, type Escolhido } from '../../../coleta/lancar/produto';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from '../../../coleta/lancar/ProdutoEscolhido';
import styles from '../Encomendas.module.css';

const NENHUM: string[] = [];

// O que já foi coletado hoje, deste produto e deste fornecedor. Sem a lista de hoje, nada.
function useColetadoHoje(usuarioId: string, produto: Escolhido | null, fornecedor: FornecedorEscolhido | null): number {
  const { data: lista } = useColeta(usuarioId, '');
  if (!produto || !fornecedor || !lista || lista.data !== hojeEmSaoPaulo()) return 0;
  const lancamentos = mesmaLinha(lista.linhas, paraEnviar(produto))?.lancamentos ?? [];
  const valem = lancamentos.filter((l) => l.motivoAnulacao === null && l.fornecedor === fornecedor.nome);
  return valem.reduce((soma, l) => soma + Math.round(l.quantidade * 1000), 0) / 1000;
}

function avisoDeColetado(quantidade: number): string {
  return quantidade > 1
    ? `Já foram coletadas ${mostrarQuantidade(quantidade)} deste fornecedor hoje. Elas não entram nesta encomenda.`
    : `Já foi coletada ${mostrarQuantidade(quantidade)} deste fornecedor hoje. Ela não entra nesta encomenda.`;
}

type Props = { usuario: Usuario; opcoes: OpcoesDaColeta; inicial: Escolhido | null };

function FormularioDeEncomendar({ usuario, opcoes, inicial }: Props) {
  const client = useQueryClient();
  const { avisarFalha } = useFalhas();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: ENCOMENDAS, muda: MUDA_COM_ENCOMENDA });
  const [preco, setPreco] = useState('');
  const [conferiuPreco, setConferiuPreco] = useState(false);
  // O preço é de 1 unidade deste produto: não passa para outro.
  const { campos, ...escolha } = useProdutoEscolhido(opcoes, inicial, limparErro, () => {
    setPreco('');
    setConferiuPreco(false);
    limparErro();
  });
  const { produto, quantidade, conferiu } = escolha;
  const [fornecedor, setFornecedor] = useState<FornecedorEscolhido | null>(null);
  const campoPreco = useRef<HTMLInputElement>(null);
  const grupoDeQuem = useRef<HTMLFieldSetElement>(null);
  // O mesmo até ser gravada: reenviar depois de uma resposta perdida não encomenda duas vezes.
  const envio = useRef<string | null>(null);
  const coletado = useColetadoHoje(usuario.id, produto, fornecedor);

  // Opcional: vazio não é erro.
  const lido = preco.trim() === '' ? null : lerPreco(preco);
  const erroDoFornecedor = erro?.field === 'fornecedorId' ? erro.message : undefined;
  const erroDoPreco = erro?.field === 'precoCentavos' ? erro.message : undefined;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'fornecedorId') grupoDeQuem.current?.focus();
    if (erro?.field === 'precoCentavos') campoPreco.current?.focus();
  }, [erro]);

  // Devolve o que foi encomendado, em texto. `null` quando já há outro aviso.
  async function enviar(certo: Escolhido, quanto: number, deQuem: FornecedorEscolhido, precoCentavos: number | null): Promise<string | null> {
    envio.current ??= crypto.randomUUID();
    try {
      const { encomenda, repetido } = await encomendar({ id: envio.current, fornecedorId: deQuem.id, quantidade: quanto, ...(precoCentavos !== null && { precoCentavos }), ...paraEnviar(certo) });
      // O primeiro envio tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o primeiro.
      const igual =
        encomenda.quantidade === quanto && encomenda.fornecedor === deQuem.nome && encomenda.nome === certo.nome && encomenda.unidade === certo.unidade && encomenda.precoCentavos === precoCentavos;
      if (!repetido || igual) return emTexto(encomenda);
      avisarFalha(`O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado. Ficou: ${emTexto(encomenda)}. Se estiver errado, abra a encomenda para mudar o preço ou cancelar.`);
      return null;
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.code === 'ID_JA_USADO') envio.current = null;
        // Pode ter gravado sem a resposta chegar.
        if (semResposta(err)) for (const queryKey of MUDA_COM_ENCOMENDA) void client.invalidateQueries({ queryKey });
      }
      throw err;
    }
  }

  function aoEnviar() {
    setConferiuPreco(true);
    if (!escolha.conferir() || !produto || quantidade === undefined) return;
    if (lido && 'erro' in lido) return campoPreco.current?.focus();
    if (!fornecedor) return grupoDeQuem.current?.focus();
    void gravar({
      acao: () => enviar(produto, quantidade, fornecedor, lido && lido.centavos),
      aviso: (texto) => texto && `Encomenda lançada: ${texto}.`,
      avisoDeFora: (texto) => (texto ? `Encomenda lançada: ${texto}.` : undefined),
      sujeito: `A encomenda de ${produto.nome}, de ${fornecedor.nome},`,
      feito: 'lançada',
    });
  }

  if (escolha.escolhendo) return <BuscaDoProduto escolha={escolha} />;
  return (
    <Formulario erro={erro && !erroDoFornecedor && !erroDoPreco ? erro.message : undefined} botao="Encomendar" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <DadosDoProduto escolha={escolha} titulo={campos.titulo} campoNome={campos.campoNome} campoUnidade={campos.campoUnidade} />
      <QuantoDoProduto escolha={escolha} campo={campos.campoQuantidade} />
      <Campo
        ref={campoPreco}
        rotulo={`Preço de 1 ${produto?.unidade ?? 'unidade'}, em R$ (opcional)`}
        name="preco"
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        value={preco}
        onChange={(event) => {
          setPreco(event.target.value);
          setConferiuPreco(false);
          limparErro();
        }}
        onBlur={() => lido && 'centavos' in lido && setPreco(mostrarPreco(lido.centavos))}
        erro={erroDoPreco ?? (conferiuPreco && lido && 'erro' in lido ? lido.erro : undefined)}
      />
      <DeQuem
        ref={grupoDeQuem}
        fornecedores={opcoes.fornecedores}
        ultimos={NENHUM}
        escolhido={fornecedor}
        onEscolher={(novo) => {
          setFornecedor(novo);
          limparErro();
        }}
        papel={usuario.papel}
        erro={erroDoFornecedor ?? (conferiu && !fornecedor ? 'Escolha o fornecedor.' : undefined)}
      />
      {/* A última coisa da tela, e sempre na página: chega com a lista da coleta, sem mover nada, e o leitor de tela anuncia. */}
      <div ref={guardarLugarNoFim} role="status">
        {coletado > 0 && <p className={styles.aviso}>{avisoDeColetado(coletado)}</p>}
      </div>
    </Formulario>
  );
}

// O produto que veio de Somar por produto. O que saiu do catálogo ou da lista de unidades não é achado, e a tela abre na busca.
function produtoDoEndereco({ produtos, unidades }: OpcoesDaColeta, busca: URLSearchParams): Escolhido | null {
  const [id, nome, unidadeId] = [busca.get('produto'), busca.get('nome'), busca.get('unidade')];
  if (id) {
    for (const produto of produtos) {
      const achada = produto.unidades.find((u) => u.produtoUnidadeId === id);
      if (achada) return { nome: produto.nome, unidade: achada.nome, conteudo: achada.conteudo, aceitaFracao: achada.aceitaFracao, produtoUnidadeId: id };
    }
    return null;
  }
  const unidade = unidades.find((u) => u.id === unidadeId);
  return nome && unidade ? { nome, unidade: unidade.nome, conteudo: null, aceitaFracao: unidade.aceitaFracao, unidadeId: unidade.id } : null;
}

function Tela({ usuario, busca }: { usuario: Usuario; busca: URLSearchParams }) {
  // Busca ao abrir e nunca com o formulário aberto: um fornecedor novo não muda a lista debaixo do dedo. Encomendar já exige internet.
  const consulta = useQuery({ queryKey: ['opcoes-da-encomenda', usuario.id], queryFn: ({ signal }) => verOpcoesDaColeta(signal), ...SO_AO_ABRIR });
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(opcoes) => <FormularioDeEncomendar usuario={usuario} opcoes={opcoes} inicial={produtoDoEndereco(opcoes, busca)} />}
    </Consulta>
  );
}

export default function NovaEncomenda() {
  const { usuario } = useQuemEntrou();
  const busca = useSearchParams();
  return usuario ? <Tela key={`${usuario.id} ${busca}`} usuario={usuario} busca={busca} /> : null;
}

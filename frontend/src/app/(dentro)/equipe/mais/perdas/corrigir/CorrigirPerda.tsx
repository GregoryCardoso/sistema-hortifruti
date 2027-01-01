'use client';

import Consulta from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { useCorrecao } from '@/lib/correcao';
import { diaEHora } from '@/lib/datas';
import { useGravacao } from '@/lib/envio';
import { MOTIVOS_DA_PERDA, MUDA_COM_PERDA, perdaEmTexto, useOpcoesDaPerda } from '@/lib/perdas';
import { useQuemEntrou } from '@/lib/sessao';
import { PERDAS } from '@/lib/telas';
import { corrigirPerda } from '@/services/api';
import type { OpcoesDaColeta, Perda } from '@/types/api';
import { comOGravado, doGravado, paraEnviar } from '../../../coleta/lancar/produto';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from '../../../coleta/lancar/ProdutoEscolhido';
import OQueEra from '../../../OQueEra';
import AbrirPerda from '../AbrirPerda';

const emUmaLinha = (texto: string) => texto.trim().replace(/\s+/g, ' ');

function FormularioDeCorrigir({ errada, opcoes }: { errada: Perda; opcoes: OpcoesDaColeta }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PERDAS, muda: MUDA_COM_PERDA });
  const corrigir = useCorrecao(errada.id, MUDA_COM_PERDA);
  const gravado = doGravado(errada);
  const { campos, ...produtoEscolhido } = useProdutoEscolhido(comOGravado(opcoes, gravado), gravado, limparErro, undefined, errada.quantidade);
  const { produto, quantidade } = produtoEscolhido;
  const motivo = useMotivo(erro, limparErro, { opcional: true, inicial: errada.motivo, prontos: MOTIVOS_DA_PERDA });

  function aoEnviar() {
    if (!produtoEscolhido.conferir() || !produto || quantidade === undefined) return;
    const porque = emUmaLinha(motivo.conferir() ?? '');
    const corpo = { quantidade, ...(porque && { motivo: porque }), ...paraEnviar(produto) };
    const sujeito = `A correção da perda de ${errada.nome}`;
    const texto = ({ certo }: { certo: boolean }) => (certo ? 'Perda corrigida.' : null);
    void gravar({
      acao: () =>
        corrigir<Perda>({
          corpo, sujeito,
          enviar: async (id) => {
            const { perda, repetido } = await corrigirPerda(errada.id, { id, ...corpo });
            return { gravado: perda, repetido };
          },
          emTexto: perdaEmTexto,
          anulado: ({ anulacao }) => anulacao !== null,
          igual: (nova) => nova.quantidade === quantidade && nova.nome === produto.nome && nova.unidade === produto.unidade && nova.conteudo === produto.conteudo && (nova.motivo ?? '') === porque,
        }),
      aviso: texto,
      avisoDeFora: texto,
      sujeito,
      feito: 'salva',
    });
  }

  if (produtoEscolhido.escolhendo) return <BuscaDoProduto escolha={produtoEscolhido} />;
  return (
    <Formulario erro={erro && !motivo.escolha.doCampo ? erro.message : undefined} botao="Salvar correção" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <OQueEra texto={[perdaEmTexto(errada), errada.motivo, diaEHora(errada.lancadoEm), errada.lancadoPor].filter(Boolean).join(', ')} />
      <DadosDoProduto escolha={produtoEscolhido} titulo={campos.titulo} campoNome={campos.campoNome} campoUnidade={campos.campoUnidade} />
      <QuantoDoProduto escolha={produtoEscolhido} campo={campos.campoQuantidade} />
      <EscolherMotivo titulo="O que houve (opcional)" prontos={MOTIVOS_DA_PERDA} escolha={motivo.escolha} grupo={motivo.grupo} campo={motivo.campo} />
    </Formulario>
  );
}

function Corrigir({ errada, usuarioId }: { errada: Perda; usuarioId: string }) {
  const consulta = useOpcoesDaPerda(usuarioId);
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(opcoes) => <FormularioDeCorrigir errada={errada} opcoes={opcoes} />}
    </Consulta>
  );
}

export default function CorrigirPerda() {
  const { usuario } = useQuemEntrou();
  if (!usuario) return null;
  return <AbrirPerda jaAnulada="Esta perda já foi anulada ou corrigida.">{(perda) => <Corrigir key={usuario.id} errada={perda} usuarioId={usuario.id} />}</AbrirPerda>;
}

'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import Consulta from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { FalhaParcial, useGravacao } from '@/lib/envio';
import { useFalhas } from '@/lib/memoria';
import { MUDA_COM_PERDA, perdaEmTexto } from '@/lib/perdas';
import { useQuemEntrou } from '@/lib/sessao';
import { PERDAS } from '@/lib/telas';
import { ApiRequestError, lancarPerda, semResposta, verOpcoesDaColeta } from '@/services/api';
import type { OpcoesDaColeta } from '@/types/api';
import { paraEnviar, type Escolhido } from '../../../coleta/lancar/produto';
import { BuscaDoProduto, DadosDoProduto, QuantoDoProduto, useProdutoEscolhido } from '../../../coleta/lancar/ProdutoEscolhido';

const PRONTOS = ['Estragou', 'Caiu ou amassou', 'Sumiu'];
const emUmaLinha = (texto: string) => texto.trim().replace(/\s+/g, ' ');

function FormularioDePerda({ opcoes }: { opcoes: OpcoesDaColeta }) {
  const client = useQueryClient();
  const { avisarFalha } = useFalhas();
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PERDAS, muda: MUDA_COM_PERDA });
  const { campos, ...produtoEscolhido } = useProdutoEscolhido(opcoes, null, limparErro);
  const { produto, quantidade } = produtoEscolhido;
  const motivo = useMotivo(erro, limparErro, { opcional: true });
  // O mesmo até ser gravada: reenviar depois de uma resposta perdida não lança duas vezes.
  const envio = useRef<string | null>(null);

  // Devolve o que foi lançado, em texto. `null` quando já há outro aviso.
  async function enviar(certo: Escolhido, quanto: number, porque: string): Promise<string | null> {
    envio.current ??= crypto.randomUUID();
    try {
      const { perda, repetido } = await lancarPerda({ id: envio.current, quantidade: quanto, ...(porque && { motivo: porque }), ...paraEnviar(certo) });
      // O primeiro envio tinha chegado sem a resposta, e a pessoa mudou algo antes de reenviar: vale o primeiro.
      const igual = perda.quantidade === quanto && perda.nome === certo.nome && perda.unidade === certo.unidade && perda.conteudo === certo.conteudo && (perda.motivo ?? '') === porque && !perda.anulacao;
      if (!repetido || igual) return perdaEmTexto(perda);
      avisarFalha(
        perda.anulacao
          ? `A perda já tinha chegado e foi anulada: ${perdaEmTexto(perda)}. Se ainda vale, lance de novo.`
          : `O primeiro envio já tinha chegado, e o que você mudou depois não foi gravado. Ficou: ${perdaEmTexto(perda)}. Se estiver errado, anule e lance de novo.`
      );
      return null;
    } catch (err) {
      if (podeTerGravado(err)) {
        for (const queryKey of MUDA_COM_PERDA) void client.invalidateQueries({ queryKey });
        const { code, status } = err;
        throw new FalhaParcial(
          { code, status, message: `${semResposta(err) ? 'Sem resposta.' : 'Algo deu errado.'} Tente de novo: não vai lançar duas vezes.` },
          `Sem resposta do sistema. A perda de ${certo.nome} pode ter sido lançada. Confira na lista.`
        );
      }
      if (err instanceof ApiRequestError && err.code === 'ID_JA_USADO') envio.current = null;
      throw err;
    }
  }

  function aoEnviar() {
    if (!produtoEscolhido.conferir() || !produto || quantidade === undefined) return;
    const porque = emUmaLinha(motivo.conferir() ?? '');
    void gravar({
      acao: () => enviar(produto, quantidade, porque),
      aviso: (texto) => texto && `Perda lançada: ${texto}.`,
      avisoDeFora: (texto) => (texto ? `Perda lançada: ${texto}.` : undefined),
      sujeito: `A perda de ${produto.nome}`,
      feito: 'lançada',
    });
  }

  if (produtoEscolhido.escolhendo) return <BuscaDoProduto escolha={produtoEscolhido} />;
  return (
    <Formulario erro={erro && !motivo.escolha.doCampo ? erro.message : undefined} botao="Lançar perda" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <DadosDoProduto escolha={produtoEscolhido} titulo={campos.titulo} campoNome={campos.campoNome} campoUnidade={campos.campoUnidade} />
      <QuantoDoProduto escolha={produtoEscolhido} campo={campos.campoQuantidade} />
      <EscolherMotivo titulo="O que houve (opcional)" prontos={PRONTOS} escolha={motivo.escolha} grupo={motivo.grupo} campo={motivo.campo} />
    </Formulario>
  );
}

function Tela({ usuarioId }: { usuarioId: string }) {
  // Busca ao abrir e nunca com o formulário aberto, como em Nova encomenda. Lançar perda já exige internet.
  const consulta = useQuery({ queryKey: ['opcoes-da-perda', usuarioId], queryFn: ({ signal }) => verOpcoesDaColeta(signal), ...SO_AO_ABRIR });
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(opcoes) => <FormularioDePerda opcoes={opcoes} />}
    </Consulta>
  );
}

export default function LancarPerda() {
  const { usuario } = useQuemEntrou();
  return usuario ? <Tela key={usuario.id} usuarioId={usuario.id} /> : null;
}

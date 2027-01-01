'use client';

import Formulario from '@/components/ui/Formulario';
import { useCorrecao } from '@/lib/correcao';
import { diaEHora, hojeEmSaoPaulo } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { useMemoria } from '@/lib/memoria';
import { corpoDaVenda, DIA_DA_PEDRA, mesmaVenda, MUDA_COM_VENDA, useVendaEmCorrecao } from '@/lib/pedra';
import { useQuemEntrou } from '@/lib/sessao';
import { telaDoProdutoDaCorrecao, VENDAS_DA_PEDRA } from '@/lib/telas';
import { corrigirVendaNaPedra } from '@/services/api';
import type { Usuario, VendaNaPedra } from '@/types/api';
import OQueEra from '../../OQueEra';
import AbrirVenda from '../AbrirVenda';
import CamposDaVenda, { useCamposDaVenda } from '../CamposDaVenda';
import DetalhesDaVenda from '../DetalhesDaVenda';
import styles from '../Pedra.module.css';

type Props = { usuario: Usuario; errada: VendaNaPedra; dia: string };

function FormularioDeCorrigir({ usuario, errada, dia }: Props) {
  const [, mudarDia] = useMemoria(DIA_DA_PEDRA, '');
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: VENDAS_DA_PEDRA, muda: MUDA_COM_VENDA });
  const corrigir = useCorrecao(errada.id, MUDA_COM_VENDA);
  const { venda, mudar } = useVendaEmCorrecao(errada);
  const { campos, ...emEdicao } = useCamposDaVenda(venda, mudar, limparErro);
  const valor = reais(errada.totalCentavos);

  function aoEnviar() {
    if (!emEdicao.conferir()) return;
    const daTela = corpoDaVenda(venda);
    const sujeito = `A correção da venda de ${valor}`;
    const texto = ({ certo }: { certo: boolean }) => (certo ? 'Venda corrigida.' : null);
    void gravar({
      acao: () =>
        corrigir<VendaNaPedra>({
          corpo: daTela, sujeito,
          enviar: async (id) => {
            const { venda: nova, repetido } = await corrigirVendaNaPedra(errada.id, { id, pessoaId: usuario.id, ...daTela });
            return { gravado: nova, repetido };
          },
          emTexto: ({ totalCentavos }) => `venda de ${reais(totalCentavos)}`,
          anulado: ({ anulacao }) => anulacao !== null,
          igual: (nova, corpos) => mesmaVenda(nova, { ...venda, envio: { id: '', desde: 0, direto: true, corpos } }),
        }),
      aviso: (feita) => {
        // A lista abre no dia da venda, mesmo que tenha passado da meia-noite.
        mudarDia(dia === hojeEmSaoPaulo() ? '' : dia);
        return texto(feita);
      },
      avisoDeFora: texto,
      sujeito,
      feito: 'salva',
    });
  }

  return (
    <Formulario erro={erro?.message} botao="Salvar correção" botaoPreso enviando={enviando} onEnviar={aoEnviar}>
      <div className={styles.tela}>
        <OQueEra texto={[valor, diaEHora(errada.vendidaEm), errada.vendidoPor].filter(Boolean).join(', ')}>
          <DetalhesDaVenda venda={errada} />
        </OQueEra>
        <CamposDaVenda edicao={emEdicao} {...campos} adicionarEm={telaDoProdutoDaCorrecao(errada.id, dia)} />
      </div>
    </Formulario>
  );
}

export default function CorrigirVenda() {
  const { usuario } = useQuemEntrou();
  if (!usuario) return null;
  return (
    <AbrirVenda jaAnulada="Esta venda já foi anulada ou corrigida.">{(venda, dia) => <FormularioDeCorrigir key={usuario.id} usuario={usuario} errada={venda} dia={dia} />}</AbrirVenda>
  );
}

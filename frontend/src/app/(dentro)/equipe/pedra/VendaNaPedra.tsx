'use client';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import Formulario from '@/components/ui/Formulario';
import { useOpcoesDaColeta } from '@/lib/coleta';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { reais } from '@/lib/dinheiro';
import { esquecerListas, FalhaParcial, useGravacao } from '@/lib/envio';
import { colocar, segundosDesde } from '@/lib/fila';
import { useAviso, useMemoria } from '@/lib/memoria';
import {
  contaDaVenda, corpoDaVenda, DIA_DA_PEDRA, enviarVenda, mesmaVenda, MUDA_COM_VENDA, textoDaVenda, TIPO_PEDRA, useVendaAberta, useVendasDoDia, useVendasEsperando, valorDoEnvio,
} from '@/lib/pedra';
import { reverSessao, useQuemEntrou } from '@/lib/sessao';
import { PEDRA, PRODUTO_DA_PEDRA, VENDAS_DA_PEDRA } from '@/lib/telas';
import { useMandarFila } from '@/lib/tiposDeEnvio';
import { ApiRequestError, semResposta } from '@/services/api';
import type { Usuario } from '@/types/api';
import { SECUNDARIA } from '../notas/PartesDaNota';
import CamposDaVenda, { TOTAL_GRANDE, useCamposDaVenda } from './CamposDaVenda';
import LinhaReservada from './LinhaReservada';
import styles from './Pedra.module.css';

const SEM_TOTAL_DO_DIA = 'Total do dia indisponível.';
const SEM_LUGAR = 'Este aparelho não conseguiu guardar a venda, e não há internet. Não feche esta tela e tente de novo.';
const SEM_LISTAS: QueryKey[] = [];

// O total é sempre o do servidor. O que espera no aparelho fica à parte, e os dois nunca são somados.
function VendidoHoje({ usuario: { id, papel } }: { usuario: Usuario }) {
  const consulta = useVendasDoDia('');
  const { data, error } = consulta;
  const falta = useVendasEsperando(id, consulta).reduce((soma, envio) => soma + valorDoEnvio(envio), 0);
  const texto = (centavos: number) => `${papel === 'admin' ? 'Vendido na pedra hoje' : 'Você vendeu hoje'}: ${reais(centavos)}`;
  const faltaEnviar = (centavos: number) => `Falta enviar: ${reais(centavos)}`;
  return (
    <div>
      <LinhaReservada texto={error ? SEM_TOTAL_DO_DIA : data ? texto(data.totais.totalCentavos) : ''} textos={[texto(TOTAL_GRANDE), SEM_TOTAL_DO_DIA]} />
      <LinhaReservada texto={falta > 0 ? faltaEnviar(falta) : ''} textos={[faltaEnviar(TOTAL_GRANDE)]} />
    </div>
  );
}

function FormularioDaVenda({ usuario }: { usuario: Usuario }) {
  const client = useQueryClient();
  const { avisar } = useAviso();
  const [, mudarDia] = useMemoria(DIA_DA_PEDRA, '');
  // As listas só mudam quando a venda chega: quem cuida delas é a fila ou o envio direto.
  const { enviando, erro, limparErro, liberar, gravar } = useGravacao({ lista: VENDAS_DA_PEDRA, muda: SEM_LISTAS });
  const mandar = useMandarFila();
  // Só para ficarem no aparelho: basta abrir esta tela uma vez com internet para depois vender com itens sem ela.
  useOpcoesDaColeta(usuario.id);
  const { venda, mudar, recomecar, comecarEnvio, irDireto, soltarEnvio, guardou, esquecer } = useVendaAberta();
  // "Venda guardada: ...". Sem conexão, a faixa dela toma o lugar do aviso, e a pessoa ficaria sem saber que guardou.
  const [guardada, setGuardada] = useState('');
  const { campos, ...emEdicao } = useCamposDaVenda(venda, mudar, () => {
    setGuardada('');
    limparErro();
  });
  const { conta, conferir } = emEdicao;
  const { falha: semConexao } = useQuemEntrou();
  // Qual dos dois botões foi tocado.
  const [saindo, setSaindo] = useState(false);

  // O cursor já começa no lugar certo. A moldura põe o foco no título ao trocar de tela, e este vem depois.
  useEffect(() => {
    const espera = setTimeout(() => (campos.total.current ?? campos.adicionar.current)?.focus());
    return () => clearTimeout(espera);
  }, [campos]);
  // Depois de salvar, os campos só aceitam o foco quando deixam de estar travados.
  const recomecou = useRef(false);
  useEffect(() => {
    if (enviando || !recomecou.current) return;
    recomecou.current = false;
    (campos.total.current ?? campos.adicionar.current)?.focus();
  }, [enviando, campos]);

  // Diz como ficou: "salva" é só o que o servidor confirmou.
  async function enviar(): Promise<'guardada' | 'salva'> {
    const enviada = comecarEnvio();
    const { id, desde, direto } = enviada.envio;
    const corpo = corpoDaVenda(enviada);
    if (!direto) {
      if (await colocar({ id, pessoaId: usuario.id, tipo: TIPO_PEDRA, texto: textoDaVenda(enviada), corpo, em: desde })) {
        guardou(enviada);
        void mandar();
        return 'guardada';
      }
      irDireto(id);
    }
    const buscarDeNovo = () => MUDA_COM_VENDA.forEach((queryKey) => void client.invalidateQueries({ queryKey }));
    try {
      const { venda: gravada, repetido } = await enviarVenda({ id, pessoaId: usuario.id, corpo, haSegundos: segundosDesde(desde) });
      if (repetido && (gravada.anulacao || !mesmaVenda(gravada, enviada))) {
        // O primeiro envio tinha chegado, e a tela já tem outra coisa: só a pessoa sabe se é correção ou outra venda.
        soltarEnvio(id);
        buscarDeNovo();
        const ja = `A venda de ${reais(gravada.totalCentavos)}`;
        const texto = gravada.anulacao
          ? `${ja} já tinha sido salva e foi anulada. Se ainda vale, salve de novo.`
          : `${ja} já estava salva. Se esta é outra venda, salve de novo. Se era para corrigir, ${usuario.papel === 'admin' ? 'toque em Corrigir na primeira, em Vendas do dia' : 'peça ao dono para corrigir a primeira'}.`;
        throw new FalhaParcial({ code: 'VENDA_JA_SALVA', message: texto }, texto);
      }
      esquecer(enviada);
      esquecerListas(client, MUDA_COM_VENDA);
      return 'salva';
    } catch (err) {
      if (err instanceof FalhaParcial || !(err instanceof ApiRequestError)) throw err;
      if (err.code === 'OUTRA_PESSOA') reverSessao(client);
      else if (podeTerGravado(err)) {
        buscarDeNovo();
        const { code, status } = err;
        const mudo = semResposta(err);
        const semSinal = mudo ? 'Sem resposta do sistema.' : 'Algo deu errado.';
        throw new FalhaParcial(
          { code, status, message: mudo ? SEM_LUGAR : `${semSinal} Toque de novo em salvar: a venda não entra duas vezes.` },
          `${semSinal} A venda de ${reais(contaDaVenda(enviada).recebido)} pode ter sido salva. Confira em Vendas do dia.`
        );
      }
      // O `id` é de outra pessoa, ou passou do prazo: nada foi gravado, e o próximo toque é um envio novo.
      if (err.code === 'ID_JA_USADO' || err.field === 'haSegundos') soltarEnvio(id);
      throw err;
    }
  }

  function salvar(eSair: boolean) {
    if (enviando || !conferir()) return;
    setSaindo(eSair);
    const valor = reais(conta.recebido);
    const avisoDe = (como: string) => `Venda ${como}: ${valor}.`;
    const comum = { acao: enviar, sujeito: `A venda de ${valor}`, feito: 'guardada' };
    if (eSair) {
      // A lista abre em hoje, onde está a venda.
      void gravar({ ...comum, aviso: (como) => { mudarDia(''); return avisoDe(como); }, avisoDeFora: avisoDe });
    } else {
      void gravar({
        ...comum,
        mostrar: (como) => {
          recomecar();
          emEdicao.recomecar();
          avisar({ texto: avisoDe(como), tela: PEDRA });
          setGuardada(como === 'guardada' ? avisoDe(como) : '');
          recomecou.current = true;
          liberar();
        },
      });
    }
  }

  return (
    <Formulario
      erro={erro?.message}
      botao="Salvar e nova venda"
      botaoPreso
      enviando={enviando}
      onEnviar={() => salvar(false)}
      outraAcao={{ botao: 'Salvar', enviando: enviando && saindo, onEnviar: () => salvar(true) }}
    >
      <div className={styles.tela}>
        <CamposDaVenda edicao={emEdicao} {...campos} adicionarEm={PRODUTO_DA_PEDRA} linhaLivre={semConexao ? guardada : ''} />
        <Link href={VENDAS_DA_PEDRA} prefetch={false} className={SECUNDARIA}>
          Ver vendas do dia
        </Link>
        <VendidoHoje usuario={usuario} />
      </div>
    </Formulario>
  );
}

export default function VendaNaPedra() {
  const { usuario } = useQuemEntrou();
  return usuario ? <FormularioDaVenda key={usuario.id} usuario={usuario} /> : null;
}

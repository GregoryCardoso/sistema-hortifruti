'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Confirmacao from '@/components/Confirmacao';
import Consulta from '@/components/Consulta';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import { consultaDoCatalogo } from '@/lib/catalogo';
import { diaDaSemana } from '@/lib/datas';
import { useEnvio } from '@/lib/envio';
import { useAviso, useQuantidadesErradas } from '@/lib/memoria';
import { consultaDasOpcoes, consultaDoPedido, NOME_DA_SITUACAO, textosDoTotal, usePedidos, useProximasEntregas } from '@/lib/pedidos';
import { useRascunho } from '@/lib/rascunho';
import { useQuemEntrou } from '@/lib/sessao';
import { CATALOGO, REVISAR } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';
import type { ProximaEntrega } from '@/types/api';
import styles from './Inicio.module.css';
import { montarRepeticao } from './repetir';

const REPETIR = 'Repetir último pedido';
const NADA_DISPONIVEL = 'Nenhum produto do último pedido está disponível agora.';
const OUTRO_RASCUNHO = 'Há um pedido sendo montado. Toque de novo para decidir se quer trocar.';

// A API não diz quantos itens há. Sem nenhum valor somado, tudo está a confirmar.
const totalDa = ({ totalCentavos, itensSemPreco }: ProximaEntrega) =>
  textosDoTotal({ totalCentavos, itensSemPreco, quantosItens: totalCentavos === 0 ? itensSemPreco : Infinity });

function ProximasEntregas() {
  const consulta = useProximasEntregas();
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        Próxima entrega
      </h2>
      <Consulta consulta={consulta} textoAntiga="Não foi possível atualizar. A entrega pode ter mudado.">
        {(entregas) =>
          entregas.length === 0 ? (
            <p>Nenhuma entrega marcada.</p>
          ) : (
            <Cartoes>
              {entregas.map((entrega, i) => (
                <Cartao
                  key={i}
                  titulo={diaDaSemana(entrega.data)}
                  detalhes={[entrega.endereco, entrega.pedidos === 1 ? '1 pedido' : `${entrega.pedidos} pedidos`, ...totalDa(entrega)]}
                  etiquetas={[NOME_DA_SITUACAO[entrega.situacao]]}
                />
              ))}
            </Cartoes>
          )
        }
      </Consulta>
    </section>
  );
}

type PropsDeRepetir = { usuarioId: string; pedidoId: string; montagem: ReturnType<typeof useRascunho> };

// Só monta o rascunho e abre Revisar. Quem envia é a pessoa.
function Repetir({ usuarioId, pedidoId, montagem: { rascunho, repetir } }: PropsDeRepetir) {
  const client = useQueryClient();
  const router = useRouter();
  const { avisar } = useAviso();
  const { esquecerErradas } = useQuantidadesErradas('rascunho');
  const { enviando, erro, enviar, limparErro } = useEnvio();
  // O erro aparece onde a pessoa tocou. Se outra aba montou um pedido agora, o botão passa a perguntar, com a pergunta ainda fechada.
  const [naPergunta, setNaPergunta] = useState(false);
  const aberto = useRef(false);
  useEffect(() => {
    aberto.current = true;
    return () => {
      aberto.current = false;
    };
  }, []);

  const aoRepetir = () => {
    const trocarId = rascunho?.id ?? null;
    setNaPergunta(rascunho !== null);
    return enviar(async () => {
      // Tudo de agora: o que está na memória pode ser de antes de um produto acabar.
      const [pedido, produtos, opcoes] = await Promise.all([
        client.fetchQuery(consultaDoPedido(pedidoId)), client.fetchQuery(consultaDoCatalogo(usuarioId)), client.fetchQuery(consultaDasOpcoes),
      ]);
      // Saiu da tela antes da resposta: desistiu.
      if (!aberto.current) return;
      const { itens, enderecoId, fora } = montarRepeticao(pedido, produtos, opcoes);
      if (itens.length === 0) throw new ApiRequestError({ code: 'PRODUTO_INDISPONIVEL', message: NADA_DISPONIVEL });
      if (!repetir({ itens, enderecoId }, trocarId)) throw new ApiRequestError({ code: 'OUTRO_RASCUNHO', message: OUTRO_RASCUNHO });
      esquecerErradas();
      if (fora) avisar({ texto: fora, tela: REVISAR });
      router.push(REVISAR);
    });
  };

  return (
    <>
      {erro && !naPergunta && (
        <p role="alert" className={styles.erro}>
          {erro.message}
        </p>
      )}
      {rascunho ? (
        <Confirmacao
          gatilho={REPETIR}
          pergunta="Trocar o pedido que você está montando?"
          explicacao="Os itens que você escolheu saem, e entram os do último pedido."
          acao="Trocar"
          enviando={enviando}
          erro={naPergunta ? erro?.message : undefined}
          onAbrir={limparErro}
          onConfirmar={aoRepetir}
        />
      ) : (
        <Button variant="secundaria" loading={enviando} onClick={aoRepetir}>
          {REPETIR}
        </Button>
      )}
    </>
  );
}

function InicioDe({ usuarioId }: { usuarioId: string }) {
  const montagem = useRascunho(usuarioId, 'rascunho');
  const ultimo = usePedidos().data?.find((pedido) => pedido.situacao !== 'cancelado');
  return (
    <div className={styles.tela}>
      <ProximasEntregas />
      {ultimo && (
        <div className={styles.secao}>
          <Repetir usuarioId={usuarioId} pedidoId={ultimo.id} montagem={montagem} />
        </div>
      )}
      <AcaoDaTela>
        <Link href={CATALOGO} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          {montagem.rascunho ? 'Continuar pedido' : 'Novo pedido'}
        </Link>
      </AcaoDaTela>
    </div>
  );
}

export default function Inicio() {
  const { usuario } = useQuemEntrou();
  return usuario ? <InicioDe key={usuario.id} usuarioId={usuario.id} /> : null;
}

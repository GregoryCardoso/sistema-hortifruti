'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import { Cartoes } from '@/components/Cartao';
import Confirmacao from '@/components/Confirmacao';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import VerComoFicou from '@/components/VerComoFicou';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { diaDaSemana, hojeEmSaoPaulo } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useEnvio, useGravacao } from '@/lib/envio';
import { NOME_DO_STATUS, useDataAoEmitir, useOrigemDaNota, useOutrasNotas } from '@/lib/notas';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota, quantosItens } from '@/lib/pedidos';
import { mostrarQuantidade } from '@/lib/quantidade';
import { PEDIDOS_PENDENTES, telaDeEmitir, verNota } from '@/lib/telas';
import { ApiRequestError, buscarNota, emitirNota, verFaltaNaNota } from '@/services/api';
import type { FaltaNaNota, NotaDoAdmin, OutraNota } from '@/types/api';
import { NotaNaoEncontrada, notaSumiu } from '../../notas/NotaNaoEncontrada';
import { SECUNDARIA } from '../../notas/PartesDaNota';
import styles from '../Pedidos.module.css';
import FaltaNoGalpao from './FaltaNoGalpao';

const soNumero = ({ numero }: { numero: number }) => numeroDaNota(numero).replace('Nota ', '');

// O que muda com a data escolhida, abaixo do campo.
function textoDaData({ dataEntrega, historico }: NotaDoAdmin, data: string): string {
  // Já mudada em outra emissão, a data não é mais a que o cliente pediu.
  const deQuem = historico.some((passo) => passo.dataAntes) ? 'A entrega está marcada para' : 'O cliente pediu para';
  const partes = [`${deQuem} ${diaDaSemana(dataEntrega)}.`];
  if (data !== '' && data !== dataEntrega) partes.push('O cliente vai ver a data nova.');
  if (data === dataEntrega && dataEntrega < hojeEmSaoPaulo()) partes.push('Este dia já passou. Confira a data.');
  return partes.join(' ');
}

function OutraNotaDoDia({ outra, aoVer }: { outra: OutraNota; aoVer: () => void }) {
  return (
    <li className={styles.cartao}>
      <div className={styles.dados}>
        <h3 className={styles.dia}>{numeroDaNota(outra.numero)}</h3>
        <p className={styles.etiqueta}>{NOME_DO_STATUS[outra.status]}</p>
        <p>{reais(outra.totalCentavos)}</p>
      </div>
      <Link href={verNota(outra.id)} prefetch={false} className={SECUNDARIA} onClick={aoVer}>
        {`Ver nota ${soNumero(outra)}`}
      </Link>
    </li>
  );
}

type Props = { nota: NotaDoAdmin; estoque: FaltaNaNota | null; verComoFicou: () => Promise<void> };

function FormularioDeEmitir({ nota, estoque, verComoFicou }: Props) {
  const { id, numero, cliente, endereco, dataEntrega, pedidos, totalCentavos, marca } = nota;
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PEDIDOS_PENDENTES, muda: MUDA_COM_ITEM_RESOLVIDO });
  const recarga = useEnvio();
  const [, setOrigem] = useOrigemDaNota();
  // O campo usa o estado, que muda na hora. A memória é para quando a pessoa volta da outra nota.
  const [escolhida, escolher] = useDataAoEmitir();
  const [data, setData] = useState(escolhida?.id === id ? escolhida.data : dataEntrega);
  const [semData, setSemData] = useState(false);
  const doDia = useOutrasNotas(id, data === dataEntrega ? '' : data);
  const outras = doDia.data ?? [];
  // As que estavam na tela ao abrir a pergunta. Podem ser buscadas de novo com ela aberta, e o admin confirmaria uma nota que não viu.
  const [vistas, setVistas] = useState<OutraNota[] | null>(null);
  const naPergunta = vistas ?? outras;
  const pergunta = useRef<HTMLDialogElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const alerta = useRef<HTMLDivElement>(null);

  const daPagina = vistas ? null : erro;
  const daData = daPagina?.code === 'DATA_INVALIDA' ? daPagina : null;
  const geral = daData ? null : daPagina;
  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (daData) campo.current?.focus();
  }, [daData]);
  useEffect(() => {
    if (geral) alerta.current?.scrollIntoView?.({ block: 'center' });
  }, [geral]);

  function mudarData(nova: string) {
    limparErro();
    setSemData(false);
    setData(nova);
    escolher(nova === '' || nova === dataEntrega ? null : { id, data: nova });
  }

  const emitir = (confirmadas: OutraNota[]) =>
    gravar({
      acao: async () => {
        try {
          return await emitirNota(id, { marca, dataEntrega: data, outrasVistas: confirmadas.map((outra) => outra.id) });
        } catch (err) {
          // Surgiu outra: ela aparece na tela, e a próxima pergunta já a inclui.
          if (err instanceof ApiRequestError && err.code === 'OUTRA_NOTA_NO_DIA') {
            await doDia.refetch();
            pergunta.current?.close();
          }
          throw err;
        }
      },
      aviso: `${numeroDaNota(numero)} emitida para ${diaDaSemana(data)}.`,
      sujeito: `A ${numeroDaNota(numero).toLowerCase()}`,
      feito: 'emitida',
    });

  function aoTocar() {
    limparErro();
    recarga.limparErro();
    if (data === '') {
      setSemData(true);
      campo.current?.focus();
      return false;
    }
    if (outras.length === 0) {
      void emitir([]);
      return false;
    }
    setVistas(outras);
  }

  const itens = pedidos.filter((pedido) => pedido.status === 'enviado').flatMap((pedido) => pedido.itens).filter((item) => item.situacao === 'ok' && item.quantidade > 0);
  const quantas = outras.length === 1 ? 'nota' : `${outras.length} notas`;
  const numeros = new Intl.ListFormat('pt-BR').format(naPergunta.map(soNumero));
  return (
    <>
      <div className={styles.tela} inert={enviando}>
        <div className={styles.dados}>
          <h2 className={styles.titulo}>{`${cliente}, ${numeroDaNota(numero).toLowerCase()}`}</h2>
          <p>{endereco}</p>
        </div>
        <div className={styles.secao}>
          <Campo
            ref={campo}
            rotulo="Data da entrega"
            name="dataEntrega"
            type="date"
            dica={textoDaData(nota, data)}
            value={data}
            onChange={(event) => mudarData(event.target.value)}
            erro={semData ? 'Escolha a data da entrega.' : daData?.message}
          />
          {/* Sempre na página: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
          <div role="status">{outras.length > 0 && <p>{`Este cliente já tem ${quantas} para ${diaDaSemana(data)}, neste endereço:`}</p>}</div>
          {outras.length > 0 && (
            <Cartoes>
              {outras.map((outra) => (
                <OutraNotaDoDia key={outra.id} outra={outra} aoVer={() => setOrigem(telaDeEmitir(id))} />
              ))}
            </Cartoes>
          )}
          {geral && (
            <div ref={alerta} className={styles.erro}>
              <p role="alert">{geral.message}</p>
              {geral.status === 409 && geral.code !== 'OUTRA_NOTA_NO_DIA' && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
            </div>
          )}
        </div>
        <div>
          <ul className={styles.avisos} aria-label="Itens">
            {itens.map(({ id: itemId, nome, unidade, conteudo, quantidade, subtotalCentavos }) => (
              <li key={itemId} className={styles.linha}>
                <span>
                  <strong>{`${mostrarQuantidade(quantidade)} ${unidade}${conteudo ? ` (${conteudo})` : ''}`}</strong>
                  {` ${nome}`}
                </span>{' '}
                <span>{reais(subtotalCentavos ?? 0)}</span>
              </li>
            ))}
          </ul>
          <FaltaNoGalpao estoque={estoque} />
          <p className={`${styles.linha} ${styles.total}`}>
            <span>Total</span> <span>{reais(totalCentavos)}</span>
          </p>
        </div>
        <div className={styles.dados}>
          <p>Depois de emitir, o cliente não muda mais o pedido.</p>
          <p className={styles.suave}>Controle interno, sem valor fiscal</p>
        </div>
      </div>
      <AcaoDaTela>
        <Confirmacao
          gatilho="Emitir nota"
          variante="principal"
          pergunta={`Ficar com ${naPergunta.length + 1} notas para o mesmo dia?`}
          explicacao={naPergunta.length === 1 ? `A nota ${numeros} continua separada.` : `As notas ${numeros} continuam separadas.`}
          acao="Sim, emitir"
          desistir="Não"
          dialogo={pergunta}
          enviando={enviando}
          erro={vistas ? erro?.message : undefined}
          onAbrir={aoTocar}
          onFechar={() => setVistas(null)}
          onConfirmar={() => vistas && void emitir(vistas)}
        />
      </AcaoDaTela>
    </>
  );
}

// Por que esta nota não pode ser emitida agora, ou `null`.
function impedimento({ status, pendencias, semItens }: NotaDoAdmin): string | null {
  if (status === 'confirmada') return 'Esta nota já foi emitida.';
  if (status !== 'aberta') return 'Esta nota não pode ser emitida.';
  if (pendencias > 0) return `Para emitir, falta resolver ou pôr preço em ${quantosItens(pendencias)}.`;
  return semItens ? 'Nenhum item para entregar.' : null;
}

// A nota e o que falta no galpão, juntos: o aviso não pode chegar depois e mover a tela. Sem ele, `null`, e a nota é emitida do mesmo jeito.
async function buscarParaEmitir(id: string, signal: AbortSignal) {
  const [nota, estoque] = await Promise.all([buscarNota(id, signal), verFaltaNaNota(id, signal).catch(() => null)]);
  return { nota, estoque };
}

function Aberta({ id }: { id: string }) {
  const consulta = useQuery({ queryKey: ['formulario-da-nota', id], queryFn: ({ signal }) => buscarParaEmitir(id, signal), ...SO_AO_ABRIR });
  if (notaSumiu(consulta.error)) return <NotaNaoEncontrada />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {({ nota, estoque }) => {
        const motivo = impedimento(nota);
        return motivo ? (
          <NaoEncontrado texto={motivo} caminho={verNota(id)} acao="Ver nota" />
        ) : (
          <FormularioDeEmitir key={consulta.dataUpdatedAt} nota={nota} estoque={estoque} verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))} />
        );
      }}
    </Consulta>
  );
}

// A conferência antes de emitir: a data, que pode mudar, os itens e o total.
export default function EmitirNota() {
  const id = useSearchParams().get('id');
  return id ? <Aberta key={id} id={id} /> : <NotaNaoEncontrada />;
}

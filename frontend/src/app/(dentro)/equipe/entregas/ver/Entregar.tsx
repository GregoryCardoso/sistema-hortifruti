'use client';

import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import { useDemora } from '@/components/Consulta';
import Foto from '@/components/Foto';
import botao from '@/components/ui/Button.module.css';
import Button from '@/components/ui/Button';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { consultaDaEntrega, MUDA_COM_ENTREGA, TIPO_ENTREGA, useEnviosDaNota, type EnvioDaEntrega } from '@/lib/entregas';
import { esquecerListas, useGravacao } from '@/lib/envio';
import { colocar, refazer, segundosDesde } from '@/lib/fila';
import { FOTO_NAO_ABRE, reduzirFoto } from '@/lib/foto';
import { useMemoria } from '@/lib/memoria';
import { numeroDaNota } from '@/lib/pedidos';
import { ENTREGAS } from '@/lib/telas';
import { useMandarFila } from '@/lib/tiposDeEnvio';
import { ApiRequestError, entregarNota, semResposta } from '@/services/api';
import type { NotaDaEntrega } from '@/types/api';
import daqui from '../Entregas.module.css';

const LADO_DA_FOTO = 1600;
// Tentar de novo não resolve: a nota não é mais desta pessoa entregar.
const ACABOU = ['JA_ENTREGUE', 'STATUS_NAO_PERMITE', 'NOTA_NAO_ENCONTRADA'];
// O recusado que ainda dá para entregar com a mesma foto, depois de a pessoa ver a nota de agora.
const DA_PARA_REFAZER = ['NOTA_MUDOU', 'STATUS_NAO_PERMITE'];
const SEM_LISTAS: QueryKey[] = [];
const SEM_RESPOSTA = 'Sem resposta do sistema. Sua foto continua aqui. Não feche o aplicativo e tente de novo.';

// `marca` é a da nota que estava na tela: se algo mudou desde então, a API recusa. `id` é o do envio, o mesmo em cada tentativa.
type NaMao = { id: string; foto: Blob; url: string; em: number; marca: string } | null;

const aVista = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });

// A foto que está na fila do aparelho. Quem usa dá uma `key` por envio.
function FotoNaFila({ foto: lida }: { foto: Blob }) {
  // Cada leitura da fila devolve outro objeto, com a mesma foto.
  const [foto] = useState(lida);
  const [url, setUrl] = useState<string | null>(null);
  const abrir = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const nova = URL.createObjectURL(foto);
      setUrl(nova);
      return () => URL.revokeObjectURL(nova);
    },
    [foto]
  );
  return <div ref={abrir}>{url && <Foto url={url} alt="Foto que você tirou" tamanho="grande" />}</div>;
}

type Props = {
  nota: NotaDaEntrega;
  usuarioId: string;
  // O status da nota deixa entregar.
  pode: boolean;
  // A nota veio do servidor com a tela já aberta.
  deAgora: boolean;
  semRede: boolean;
  // A ação principal de quem ainda não tirou a foto.
  antes?: ReactNode;
};

// A foto continua na memória ao trocar de tela, até ir para a fila do aparelho ou, se ele não guardar, direto para o servidor.
export default function Entregar({ nota: { id, numero, cliente, marca }, usuarioId, pode, deAgora, semRede, antes }: Props) {
  const client = useQueryClient();
  const mandar = useMandarFila();
  const { lida, envios } = useEnviosDaNota(usuarioId, id);
  // Até a fila ser lida, não dá para saber se já há uma foto. Se o aparelho não deixar ler, a pessoa entrega assim mesmo.
  const lendo = !lida;
  const pronta = useDemora(lendo) || lida;
  // O aparelho não guardou: daqui em diante, só o envio direto.
  const direto = useRef(false);
  // O recusado que está voltando para a fila: continua à vista até a tela trocar.
  const [refazendo, setRefazendo] = useState<EnvioDaEntrega | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [guardada, guardar] = useMemoria<NaMao>(`foto-da-entrega:${id}`, null);
  // Já entregue, continua à vista até a tela trocar: os botões de antes não podem voltar.
  const [entregue, setEntregue] = useState<NaMao>(null);
  const naMao = guardada ?? entregue;
  const [abrindo, setAbrindo] = useState(false);
  const [falha, setFalha] = useState('');
  const [acabou, setAcabou] = useState(false);
  // As listas só mudam quando a entrega chega: quem cuida delas é a fila ou o envio direto.
  const { enviando, gravar } = useGravacao({ lista: ENTREGAS, muda: SEM_LISTAS });
  const nome = numeroDaNota(numero);
  const esperando = envios.find(({ situacao }) => situacao !== 'recusado');
  const aConferir = refazendo ?? (esperando ? undefined : envios.find(({ codigo }) => pode && DA_PARA_REFAZER.includes(codigo ?? '')));
  // Recusado com esta tela aberta: a nota mostrada pode ser a de antes da mudança.
  const recusado = aConferir?.id;
  useEffect(() => {
    if (recusado) void client.invalidateQueries({ queryKey: consultaDaEntrega(id).queryKey });
  }, [client, id, recusado]);

  function esquecer() {
    if (naMao) URL.revokeObjectURL(naMao.url);
    guardar(null);
  }

  async function aoTirar(event: ChangeEvent<HTMLInputElement>) {
    const arquivo = event.target.files?.[0];
    event.target.value = '';
    if (!arquivo) return;
    const em = Date.now();
    setAbrindo(true);
    setFalha('');
    try {
      const foto = await reduzirFoto(arquivo, LADO_DA_FOTO);
      esquecer();
      guardar({ id: crypto.randomUUID(), foto, url: URL.createObjectURL(foto), em, marca });
    } catch {
      setFalha(FOTO_NAO_ABRE);
    } finally {
      setAbrindo(false);
    }
  }

  const guardadaNaFila = `Entrega da ${nome.toLowerCase()} guardada.`;
  // Devolve o aviso. "Entregue" é só o que o servidor confirmou.
  async function enviar(envio: NonNullable<NaMao>): Promise<string> {
    const { id: fotoId, foto, em, marca: vista } = envio;
    const corpo = { notaId: id, marca: vista, foto };
    const terminar = () => {
      setEntregue(envio);
      esquecer();
    };
    setFalha('');
    if (!direto.current) {
      if (await colocar({ id: fotoId, pessoaId: usuarioId, tipo: TIPO_ENTREGA, texto: `Entrega da ${nome.toLowerCase()}, ${cliente}`, corpo, em })) {
        terminar();
        void mandar();
        return guardadaNaFila;
      }
      direto.current = true;
    }
    try {
      await entregarNota({ id: fotoId, pessoaId: usuarioId, corpo, haSegundos: segundosDesde(em) });
      terminar();
      esquecerListas(client, MUDA_COM_ENTREGA);
      return `${nome} entregue.`;
    } catch (err) {
      // Pode ter gravado. Sem buscar agora: a foto e o texto sumiriam da tela.
      if (podeTerGravado(err)) void client.invalidateQueries({ queryKey: MUDA_COM_ENTREGA[0], refetchType: 'none' });
      const erro = err instanceof ApiRequestError ? err : null;
      setFalha(erro && semResposta(erro) ? SEM_RESPOSTA : (erro?.message ?? 'Algo deu errado. Tente de novo.'));
      if (erro?.code === 'NOTA_MUDOU') {
        // Só depois de mostrar os itens de agora é que a próxima tentativa vale para eles.
        const nova = await client.fetchQuery({ ...consultaDaEntrega(id), staleTime: 0 }).catch(() => null);
        if (nova) guardar((atual) => atual && { ...atual, marca: nova.marca });
      }
      if (erro && ACABOU.includes(erro.code)) {
        esquecer();
        setAcabou(true);
        // Sem buscar agora: a nota pode sumir para o funcionário, e o texto sumiria junto.
        void client.invalidateQueries({ queryKey: MUDA_COM_ENTREGA[0], refetchType: 'none' });
      }
      throw err;
    }
  }

  // A nota de agora foi conferida: a mesma foto volta para a fila, com o mesmo `id` e a mesma hora.
  async function enviarConferida(envio: EnvioDaEntrega): Promise<string> {
    setFalha('');
    setRefazendo(envio);
    try {
      if (!(await refazer(envio.id, usuarioId, { ...envio.corpo, marca }))) throw new ApiRequestError({ code: 'NAO_ESTA_NA_FILA', message: 'Esta entrega mudou. Veja em Envios.' });
    } catch (err) {
      setRefazendo(null);
      setFalha(err instanceof ApiRequestError ? err.message : 'Algo deu errado. Tente de novo.');
      throw err;
    }
    void mandar();
    return guardadaNaFila;
  }
  const comum = { aviso: (texto: string) => texto, avisoDeFora: (texto: string) => texto, sujeito: `A entrega da ${nome}`, feito: 'guardada' };

  if (aConferir) {
    return (
      <section aria-label="Foto da entrega" className={daqui.secao}>
        <FotoNaFila key={aConferir.id} foto={aConferir.corpo.foto} />
        <p>{`${cliente}, ${nome}`}</p>
        <p className={daqui.dia}>Confira se foi isto que você deixou. Se foi diferente, avise o dono.</p>
        {semRede && <p>Para conferir a nota, é preciso internet.</p>}
        {falha && (
          <p ref={aVista} role="alert" className={daqui.erro}>
            {falha}
          </p>
        )}
        {!semRede && (
          <AcaoDaTela>
            {/* Até a nota de agora chegar, o que está na tela pode ser o de antes da mudança. */}
            <Button loading={enviando || !deAgora} onClick={() => void gravar({ ...comum, acao: () => enviarConferida(aConferir) })}>
              Entregar
            </Button>
          </AcaoDaTela>
        )}
      </section>
    );
  }
  // Durante o envio, a foto que acabou de entrar na fila ainda é a da memória.
  if (esperando && !enviando) {
    return (
      <section aria-label="Foto da entrega" className={daqui.secao}>
        <FotoNaFila key={esperando.id} foto={esperando.corpo.foto} />
        <p className={daqui.dia}>{esperando.situacao === 'enviado' ? 'Já chegou. Falta atualizar a nota.' : 'Entrega guardada. Falta enviar.'}</p>
      </section>
    );
  }
  if (!pode) return null;

  const tirar = () => camera.current?.click();
  return (
    <>
      {/* Com `capture`, abre a câmera, e não a galeria. */}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Foto da entrega" onChange={aoTirar} />
      {naMao && (
        <section ref={aVista} aria-label="Foto da entrega" className={daqui.secao}>
          <Foto url={naMao.url} alt="Foto que você tirou" tamanho="grande" />
          <p>{`${cliente}, ${nome}`}</p>
          <p>Depois de entregar, não dá para desfazer.</p>
          <Button variant="secundaria" loading={abrindo} onClick={() => !enviando && tirar()}>
            Tirar outra foto
          </Button>
        </section>
      )}
      {!naMao && antes && !acabou && (
        <Button variant="secundaria" loading={abrindo || !pronta} onClick={tirar}>
          Já entreguei: tirar foto
        </Button>
      )}
      {falha && (
        <p ref={aVista} role="alert" className={daqui.erro}>
          {falha}
        </p>
      )}
      {acabou ? (
        <AcaoDaTela>
          <Link href={ENTREGAS} prefetch={false} className={`${botao.button} ${botao.principal}`}>
            Ver entregas
          </Link>
        </AcaoDaTela>
      ) : naMao ? (
        <AcaoDaTela>
          <Button
            loading={enviando || abrindo || !pronta}
            onClick={() => void gravar({ ...comum, acao: () => enviar(naMao) })}
          >
            Entregar
          </Button>
        </AcaoDaTela>
      ) : (
        (antes ?? (
          <AcaoDaTela>
            <Button loading={abrindo || !pronta} onClick={tirar}>
              Tirar foto e entregar
            </Button>
          </AcaoDaTela>
        ))
      )}
    </>
  );
}

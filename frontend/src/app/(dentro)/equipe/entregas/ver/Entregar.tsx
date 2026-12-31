'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Foto from '@/components/Foto';
import botao from '@/components/ui/Button.module.css';
import Button from '@/components/ui/Button';
import { consultaDaEntrega, MUDA_COM_ENTREGA } from '@/lib/entregas';
import { useGravacao } from '@/lib/envio';
import { segundosDesde } from '@/lib/fila';
import { FOTO_NAO_ABRE, reduzirFoto } from '@/lib/foto';
import { useMemoria } from '@/lib/memoria';
import { numeroDaNota } from '@/lib/pedidos';
import { useQuemEntrou } from '@/lib/sessao';
import { ENTREGAS } from '@/lib/telas';
import { ApiRequestError, entregarNota, semResposta } from '@/services/api';
import type { NotaDaEntrega } from '@/types/api';
import daqui from '../Entregas.module.css';

const LADO_DA_FOTO = 1600;
// Tentar de novo não resolve: a nota não é mais desta pessoa entregar.
const ACABOU = ['JA_ENTREGUE', 'STATUS_NAO_PERMITE', 'NOTA_NAO_ENCONTRADA'];
const SEM_RESPOSTA = 'Sem resposta do sistema. Sua foto continua aqui. Não feche o aplicativo e tente de novo.';

// `marca` é a da nota que estava na tela: se algo mudou desde então, a API recusa. `id` é o do envio, o mesmo em cada tentativa.
type NaMao = { id: string; foto: Blob; url: string; em: number; marca: string } | null;

const aVista = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });

// A foto continua guardada ao trocar de tela, até entregar. `antes` é a ação principal de quem ainda não tirou a foto.
export default function Entregar({ nota: { id, numero, cliente, marca }, antes }: { nota: NotaDaEntrega; antes?: ReactNode }) {
  const client = useQueryClient();
  const { usuario } = useQuemEntrou();
  const camera = useRef<HTMLInputElement>(null);
  const [guardada, guardar] = useMemoria<NaMao>(`foto-da-entrega:${id}`, null);
  // Já entregue, continua à vista até a tela trocar: os botões de antes não podem voltar.
  const [entregue, setEntregue] = useState<NaMao>(null);
  const naMao = guardada ?? entregue;
  const [abrindo, setAbrindo] = useState(false);
  const [falha, setFalha] = useState('');
  const [acabou, setAcabou] = useState(false);
  const { enviando, gravar } = useGravacao({ lista: ENTREGAS, muda: MUDA_COM_ENTREGA });
  const nome = numeroDaNota(numero);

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

  async function enviar(envio: NonNullable<NaMao>) {
    const { id: fotoId, foto, em, marca: vista } = envio;
    setFalha('');
    try {
      const { entrega } = await entregarNota({ id: fotoId, pessoaId: usuario?.id ?? '', corpo: { notaId: id, marca: vista, foto }, haSegundos: segundosDesde(em) });
      setEntregue(envio);
      esquecer();
      return entrega;
    } catch (err) {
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
        <Button variant="secundaria" loading={abrindo} onClick={tirar}>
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
            loading={enviando || abrindo}
            onClick={() => void gravar({ acao: () => enviar(naMao), aviso: `${nome} entregue.`, sujeito: `A entrega da ${nome}`, feito: 'gravada' })}
          >
            Entregar
          </Button>
        </AcaoDaTela>
      ) : (
        (antes ?? (
          <AcaoDaTela>
            <Button loading={abrindo} onClick={tirar}>
              Tirar foto e entregar
            </Button>
          </AcaoDaTela>
        ))
      )}
    </>
  );
}

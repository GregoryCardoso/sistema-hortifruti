'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import FotoDaEntrega from '@/components/FotoDaEntrega';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Button from '@/components/ui/Button';
import { diaEHora } from '@/lib/datas';
import { consultaDaEntrega, enderecoNoMapa, MUDA_COM_ENTREGA, SEM_COPIA, useEntrega } from '@/lib/entregas';
import { useGravacao } from '@/lib/envio';
import { useAviso } from '@/lib/memoria';
import { numeroDaNota } from '@/lib/pedidos';
import { useQuemEntrou } from '@/lib/sessao';
import { ENTREGAS, telaDaEntrega } from '@/lib/telas';
import { ApiRequestError, sairParaARota, semResposta } from '@/services/api';
import type { NotaDaEntrega } from '@/types/api';
import { notaSumiu } from '../../notas/NotaNaoEncontrada';
import styles from '../../notas/Notas.module.css';
import daqui from '../Entregas.module.css';
import Entregar from './Entregar';
import PagamentoDaNota from '../../notas/PagamentoDaNota';
import { CabecalhoDaNota, Pedido, SECUNDARIA, TotalDaNota } from '../../notas/PartesDaNota';

// Também quando ela saiu do que o funcionário pode ver.
const Sumiu = () => <NaoEncontrado texto="Nota não encontrada." caminho={ENTREGAS} acao="Ver entregas" />;

// O botão fica preso embaixo, e o erro pode nascer fora da tela.
const aVista = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });

// Só esta nota. Fica na mesma tela, que passa a mostrar "Em rota". O erro é de quem chama: a nota que mudou tira este botão da tela.
function Sair({ nota: { id, numero }, aoFalhar }: { nota: NotaDaEntrega; aoFalhar: (texto: string) => void }) {
  const client = useQueryClient();
  const { avisar } = useAviso();
  const { enviando, gravar } = useGravacao({ lista: ENTREGAS, muda: MUDA_COM_ENTREGA });
  async function sair() {
    aoFalhar('');
    try {
      return await sairParaARota([id]);
    } catch (err) {
      const erro = err instanceof ApiRequestError ? err : null;
      aoFalhar(erro && semResposta(erro) ? 'Para marcar a saída, é preciso internet.' : (erro?.message ?? 'Algo deu errado. Tente de novo.'));
      void client.invalidateQueries({ queryKey: consultaDaEntrega(id).queryKey });
      throw err;
    }
  }
  return (
    <AcaoDaTela>
      <Button
        loading={enviando}
        onClick={() =>
          void gravar({
            acao: sair,
            mostrar: () => avisar({ texto: `${numeroDaNota(numero)} saiu para a rota.`, tela: telaDaEntrega(id).split('?')[0] }),
            sujeito: `A saída da ${numeroDaNota(numero)}`,
            feito: 'gravada',
          })
        }
      >
        Sair para a rota
      </Button>
    </AcaoDaTela>
  );
}

type PropsDaTela = { nota: NotaDaEntrega; usuarioId: string; deAgora: boolean; semRede: boolean };

function TelaDaEntrega({ nota, usuarioId, deAgora, semRede }: PropsDaTela) {
  const [falha, setFalha] = useState('');
  return (
    <div className={styles.tela}>
      <CabecalhoDaNota nota={nota} />
      <FotoDaEntrega entrega={nota} />
      {nota.referencia && <p>{nota.referencia}</p>}
      <a href={enderecoNoMapa(nota.endereco)} target="_blank" rel="noopener noreferrer" className={SECUNDARIA}>
        Abrir mapa
      </a>
      {nota.pedidos.map((pedido) => (
        <Pedido key={pedido.id} pedido={pedido} vale={pedido.status === 'enviado' && nota.status !== 'cancelada'} />
      ))}
      <TotalDaNota nota={nota} />
      <PagamentoDaNota nota={nota} />
      {falha && (
        <p ref={aVista} role="alert" className={daqui.erro}>
          {falha}
        </p>
      )}
      {/* Quem esqueceu de marcar a saída entrega direto. */}
      {nota.status !== 'entregue' && (
        <Entregar
          {...{ nota, usuarioId, deAgora, semRede }}
          pode={nota.status === 'confirmada' || nota.status === 'em_rota'}
          antes={nota.status === 'confirmada' ? <Sair nota={nota} aoFalhar={setFalha} /> : undefined}
        />
      )}
    </div>
  );
}

function Aberta({ id, usuarioId }: { id: string; usuarioId: string }) {
  const { nota, em, falha, semRede, refetch, temCopia, deAgora } = useEntrega(usuarioId, id);
  if (notaSumiu(falha)) return <Sumiu />;
  return (
    <Consulta
      consulta={{ data: nota, error: falha, refetch }}
      textoAntiga={semRede ? `Sem internet. Nota vista em ${diaEHora(new Date(em).toISOString())}. Pode ter mudado.` : 'Não foi possível atualizar. A nota pode ter mudado.'}
      textoSemInternet={temCopia ? undefined : SEM_COPIA}
    >
      {(aberta) => <TelaDaEntrega nota={aberta} {...{ usuarioId, deAgora, semRede }} />}
    </Consulta>
  );
}

export default function VerEntrega() {
  const id = useSearchParams().get('id');
  const { usuario } = useQuemEntrou();
  if (!id) return <Sumiu />;
  return usuario ? <Aberta key={`${usuario.id} ${id}`} id={id} usuarioId={usuario.id} /> : null;
}

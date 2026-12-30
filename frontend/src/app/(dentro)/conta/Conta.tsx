'use client';

import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { useEnvio } from '@/lib/envio';
import { apagarTudo, comecarSaida } from '@/lib/aparelho';
import { useFila } from '@/lib/fila';
import { NOME_DO_PAPEL } from '@/lib/papeis';
import { useRascunhosAbertos } from '@/lib/rascunho';
import { enviarSemConsulta, registrarFalha, trocarDeConta, useQuemEntrou } from '@/lib/sessao';
import { sair } from '@/services/api';
import type { Usuario } from '@/types/api';
import styles from './Conta.module.css';

// Sair não apaga o que espera, e não é impedido.
function AvisoDePendencia({ pessoaId }: { pessoaId: string }) {
  const faltam = useFila(pessoaId)?.filter(({ situacao }) => situacao !== 'enviado').length ?? 0;
  if (faltam === 0) return null;
  return (
    <p className={styles.rascunho}>
      {faltam === 1
        ? '1 lançamento ainda não foi enviado. Ele fica neste aparelho e só vai quando você entrar de novo aqui.'
        : `${faltam} lançamentos ainda não foram enviados. Eles ficam neste aparelho e só vão quando você entrar de novo aqui.`}
    </p>
  );
}

function ContaDe({ usuario }: { usuario: Usuario }) {
  const client = useQueryClient();
  const { length: rascunhos } = useRascunhosAbertos(usuario.id);
  const { enviando, erro, enviar } = useEnvio();

  const aoSair = () =>
    enviar(async () => {
      // Já no toque: se a resposta se perder, a sessão pode ter acabado mesmo assim.
      comecarSaida();
      try {
        await enviarSemConsulta(client, sair);
      } catch (err) {
        // De novo: uma consulta que passou na frente da saída pode ter tirado a marca, ou guardado o catálogo.
        comecarSaida();
        registrarFalha(client, err as Error);
        throw err;
      }
      // Um catálogo que chegou durante a saída foi guardado de novo.
      apagarTudo();
      trocarDeConta(client, '/entrar/');
    });

  return (
    <>
      <p className={styles.nome}>{usuario.nome}</p>
      <p className={styles.papel}>{NOME_DO_PAPEL[usuario.papel]}</p>
      <div className={styles.acao}>
        {usuario.papel !== 'cliente' && <AvisoDePendencia pessoaId={usuario.id} />}
        {rascunhos > 0 && (
          <p className={styles.rascunho}>
            {rascunhos === 1 ? 'Ao sair, o pedido que você está montando será apagado.' : 'Ao sair, os pedidos que você está montando serão apagados.'}
          </p>
        )}
        {erro && (
          <p role="alert" className={styles.falha}>
            Não foi possível sair. Confira sua internet e tente de novo.
          </p>
        )}
        <Button loading={enviando} onClick={aoSair}>
          Sair
        </Button>
      </div>
    </>
  );
}

export default function Conta() {
  const { usuario } = useQuemEntrou();
  return usuario ? <ContaDe key={usuario.id} usuario={usuario} /> : null;
}

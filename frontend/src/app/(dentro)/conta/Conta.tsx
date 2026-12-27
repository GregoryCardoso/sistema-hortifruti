'use client';

import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { useEnvio } from '@/lib/envio';
import { NOME_DO_PAPEL } from '@/lib/papeis';
import { enviarSemConsulta, registrarFalha, trocarDeConta, useQuemEntrou } from '@/lib/sessao';
import { sair } from '@/services/api';
import styles from './Conta.module.css';

export default function Conta() {
  const client = useQueryClient();
  const { usuario } = useQuemEntrou();
  const { enviando, erro, enviar } = useEnvio();

  if (!usuario) return null;

  const aoSair = () =>
    enviar(async () => {
      try {
        await enviarSemConsulta(client, sair);
      } catch (err) {
        registrarFalha(client, err as Error);
        throw err;
      }
      trocarDeConta(client, '/entrar/');
    });

  return (
    <>
      <p className={styles.nome}>{usuario.nome}</p>
      <p className={styles.papel}>{NOME_DO_PAPEL[usuario.papel]}</p>
      <div className={styles.acao}>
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

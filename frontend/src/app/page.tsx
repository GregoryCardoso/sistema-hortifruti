'use client';

import { useQueryClient } from '@tanstack/react-query';
import { UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import TelaSituacao, { situacaoDoErro, VERIFICANDO } from '@/components/TelaSituacao';
import styles from '@/components/TelaSituacao.module.css';
import Button from '@/components/ui/Button';
import { useEnvio } from '@/lib/envio';
import { pararConsultaDaSessao, trocarDeConta, useSessao } from '@/lib/sessao';
import { sair } from '@/services/api';
import type { Papel, Usuario } from '@/types/api';

const PAPEIS: Record<Papel, string> = { admin: 'Administrador', funcionario: 'Funcionário', cliente: 'Cliente' };

function QuemEntrou({ usuario }: { usuario: Usuario }) {
  const client = useQueryClient();
  const { enviando, erro, enviar } = useEnvio();

  const aoSair = () =>
    enviar(async () => {
      await pararConsultaDaSessao(client);
      await sair();
      trocarDeConta(client, '/entrar/');
    });

  const texto = (
    <>
      <p>{usuario.nome}</p>
      <p className={styles.papel}>{PAPEIS[usuario.papel]}</p>
    </>
  );
  return (
    <TelaSituacao situacao={{ texto, Icone: UserRound, cor: 'folha' }} cheia>
      {erro && (
        <p role="alert" className={styles.falha}>
          Não foi possível sair. Confira sua internet e tente de novo.
        </p>
      )}
      <Button loading={enviando} onClick={aoSair}>
        Sair
      </Button>
    </TelaSituacao>
  );
}

export default function PaginaInicial() {
  const router = useRouter();
  const { data: usuario, error, isFetching, refetch } = useSessao();

  useEffect(() => {
    if (usuario === null) router.replace('/entrar');
  }, [usuario, router]);

  if (usuario) return <QuemEntrou usuario={usuario} />;
  if (usuario === null || !error) return <TelaSituacao situacao={VERIFICANDO} />;
  return (
    <TelaSituacao situacao={situacaoDoErro(error)}>
      {/* `cancelRefetch: false`: o segundo toque aproveita a consulta que já está em andamento. */}
      <Button loading={isFetching} onClick={() => refetch({ cancelRefetch: false })}>
        Tentar de novo
      </Button>
    </TelaSituacao>
  );
}

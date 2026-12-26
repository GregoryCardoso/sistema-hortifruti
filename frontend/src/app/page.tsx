'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import SemPessoa from '@/components/SemPessoa';
import { useQuemEntrou } from '@/lib/sessao';
import { telaInicial } from '@/lib/telas';

// Só encaminha: para a tela inicial de quem entrou ou para Entrar.
export default function PaginaInicial() {
  const router = useRouter();
  const { usuario, falha, tentando, tentarDeNovo } = useQuemEntrou();

  useEffect(() => {
    if (usuario !== undefined) router.replace(usuario ? telaInicial(usuario.papel) : '/entrar/');
  }, [usuario, router]);

  return <SemPessoa falha={usuario === undefined ? falha : null} tentando={tentando} tentarDeNovo={tentarDeNovo} />;
}

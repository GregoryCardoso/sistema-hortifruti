'use client';

import { useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { abrirDoZero } from '@/lib/navegar';
import { aoTrocarEmOutraAba, pararConsultaDaSessao, useInsistir, useQuemEntrou } from '@/lib/sessao';
import { telaDe } from '@/lib/telas';

// Não mostra nada. Recomeça a página quando a conta muda por fora dela, para não aparecer dado da pessoa anterior.
export default function TrocaDeConta() {
  const client = useQueryClient();
  const { usuario, guardado, falha } = useQuemEntrou();
  useInsistir(falha);
  // Compara com a pessoa mostrada. Entrar e Convite não mostram quem está guardado no aparelho.
  const caminho = usePathname();
  const naoMostrada = guardado && !telaDe(caminho);
  const anterior = useRef<string | null>(null);

  useEffect(() => {
    if (usuario === undefined || naoMostrada) return;
    const atual = usuario?.id ?? null;
    if (anterior.current && anterior.current !== atual) abrirDoZero('/');
    anterior.current = atual;
  }, [usuario, naoMostrada]);

  useEffect(
    () =>
      aoTrocarEmOutraAba(() => {
        // A resposta de uma consulta em andamento ainda seria da pessoa anterior.
        void pararConsultaDaSessao(client);
        abrirDoZero('/');
      }),
    [client]
  );

  useEffect(() => {
    // O navegador guarda a página como estava. Sai escondida, para o nome não piscar quando a pessoa volta.
    function esconder(event: PageTransitionEvent) {
      if (event.persisted) document.documentElement.style.visibility = 'hidden';
    }
    function conferirVolta(event: PageTransitionEvent) {
      if (event.persisted) abrirDoZero('/');
    }
    window.addEventListener('pagehide', esconder);
    window.addEventListener('pageshow', conferirVolta);
    return () => {
      window.removeEventListener('pagehide', esconder);
      window.removeEventListener('pageshow', conferirVolta);
    };
  }, []);

  return null;
}

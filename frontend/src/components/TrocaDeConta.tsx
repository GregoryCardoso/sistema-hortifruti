'use client';

import { useEffect, useRef } from 'react';
import { abrirDoZero } from '@/lib/navegar';
import { aoTrocarEmOutraAba, useSessao } from '@/lib/sessao';

const recomecar = () => abrirDoZero('/');

// Não mostra nada. Recomeça a página quando a conta muda por fora dela, para não aparecer dado da pessoa anterior.
export default function TrocaDeConta() {
  const { data: usuario } = useSessao();
  const anterior = useRef<string | null>(null);

  useEffect(() => {
    if (usuario === undefined) return;
    const atual = usuario?.id ?? null;
    if (anterior.current && anterior.current !== atual) recomecar();
    anterior.current = atual;
  }, [usuario]);

  useEffect(() => aoTrocarEmOutraAba(recomecar), []);

  useEffect(() => {
    // O navegador guarda a página como estava. Sai escondida, para o nome não piscar quando a pessoa volta.
    function esconder(event: PageTransitionEvent) {
      if (event.persisted) document.documentElement.style.visibility = 'hidden';
    }
    function conferirVolta(event: PageTransitionEvent) {
      if (event.persisted) recomecar();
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

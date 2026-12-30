'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// O lugar fixo logo acima do menu. Quem põe é a moldura (Area).
export const LugarDaAcao = createContext<HTMLElement | null>(null);

// O fim do conteúdo, para o aviso que chega depois: no meio da página, ele empurraria o que vem abaixo.
export const FimDoConteudo = createContext<HTMLElement | null>(null);

// A ação principal da tela, sempre à vista. Uma por tela.
export default function AcaoDaTela({ children }: { children: ReactNode }) {
  const lugar = useContext(LugarDaAcao);
  return lugar && createPortal(children, lugar);
}

'use client';

import { useEffect, useRef, useState, type Ref } from 'react';
import Campo from '@/components/ui/Campo';
import { documentoPareceErrado } from '@/lib/documento';

const PARECE_ERRADO = 'Este CPF ou CNPJ parece errado. Confira. Você pode salvar assim mesmo.';
// O aviso empurra o que está embaixo. Entrando no meio do toque em "Salvar", o botão sairia do lugar e o toque se perderia.
const DEPOIS_DO_TOQUE_MS = 300;

type Props = { valor: string; onMudar: (valor: string) => void; erro?: string; dica?: string; ref?: Ref<HTMLInputElement> };

// RN49: o que parece errado só avisa, ao abrir e ao sair do campo. Nunca impede de salvar.
export default function CampoDocumento({ valor, onMudar, erro, dica, ref }: Props) {
  const [avisar, setAvisar] = useState(() => documentoPareceErrado(valor));
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(espera.current), []);

  return (
    <Campo
      ref={ref}
      rotulo="CPF ou CNPJ (opcional)"
      name="documento"
      autoComplete="off"
      maxLength={20}
      value={valor}
      onChange={(event) => {
        clearTimeout(espera.current);
        // Some ao corrigir ou apagar. Depois disso, só volta ao sair do campo.
        if (!documentoPareceErrado(event.target.value)) setAvisar(false);
        onMudar(event.target.value);
      }}
      onBlur={() => {
        clearTimeout(espera.current);
        if (documentoPareceErrado(valor)) espera.current = setTimeout(() => setAvisar(true), DEPOIS_DO_TOQUE_MS);
      }}
      erro={erro}
      aviso={avisar ? PARECE_ERRADO : ''}
      dica={dica}
    />
  );
}

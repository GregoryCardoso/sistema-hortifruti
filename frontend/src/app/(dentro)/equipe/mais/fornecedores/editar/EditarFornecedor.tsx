'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { telaDeEditarFornecedor } from '@/lib/telas';
import FormularioDoFornecedor from '../FormularioDoFornecedor';
import { AbrirFornecedor, FornecedorNaoEncontrado } from '../Partes';

export default function EditarFornecedor() {
  const busca = useSearchParams();
  const router = useRouter();
  // O link guardado, de antes da tela Fornecedor, vem com `?id=`. O endereço é trocado para "Voltar" saber de quem é.
  const antigo = busca.get('fornecedor') ? null : busca.get('id');
  const id = busca.get('fornecedor') ?? antigo;
  useEffect(() => {
    if (antigo) router.replace(telaDeEditarFornecedor(antigo));
  }, [antigo, router]);
  if (!id) return <FornecedorNaoEncontrado />;
  return (
    <AbrirFornecedor key={id} id={id}>
      {(fornecedor, verComoFicou) => <FormularioDoFornecedor fornecedor={fornecedor} verComoFicou={verComoFicou} />}
    </AbrirFornecedor>
  );
}

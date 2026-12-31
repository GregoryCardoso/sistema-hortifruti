'use client';

import { useSearchParams } from 'next/navigation';
import AbrirPessoa from '@/components/AbrirPessoa';
import FormularioDaPessoa from '@/components/FormularioDaPessoa';
import { telaDoAcesso } from '@/lib/telas';
import { AbrirFornecedor, FornecedorNaoEncontrado } from '../Partes';

export default function EditarPessoaDoFornecedor() {
  const busca = useSearchParams();
  const dele = busca.get('fornecedor');
  if (!dele) return <FornecedorNaoEncontrado />;
  return (
    <AbrirFornecedor key={dele} id={dele}>
      {({ id, nome, ativo }) => (
        <AbrirPessoa id={busca.get('id')} fornecedorId={id} lista={{ caminho: telaDoAcesso(id), acao: 'Ver acesso do fornecedor' }}>
          {(pessoa, verComoFicou) => <FormularioDaPessoa dono={{ papel: 'fornecedor', id, nome, ativo }} pessoa={pessoa} verComoFicou={verComoFicou} />}
        </AbrirPessoa>
      )}
    </AbrirFornecedor>
  );
}

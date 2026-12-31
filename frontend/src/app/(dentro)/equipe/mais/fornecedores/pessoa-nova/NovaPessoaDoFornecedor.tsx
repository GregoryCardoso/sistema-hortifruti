'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Consulta from '@/components/Consulta';
import FormularioDaPessoa from '@/components/FormularioDaPessoa';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { listarPessoasDoFornecedor } from '@/services/api';
import type { Fornecedor } from '@/types/api';
import styles from '../Fornecedor.module.css';
import { AbrirFornecedor, FornecedorNaoEncontrado } from '../Partes';

// A primeira pessoa quase sempre usa o telefone de contato, se o cadastro tiver um. Para as outras, ele já tem dono.
function ComTelefone({ fornecedor }: { fornecedor: Fornecedor }) {
  const { id, nome, telefone, ativo } = fornecedor;
  const consulta = useQuery({ queryKey: ['formulario-de-nova-pessoa', id], queryFn: ({ signal }) => listarPessoasDoFornecedor(id, signal), ...SO_AO_ABRIR });
  if (!ativo) return <p className={styles.desativado}>Este fornecedor está desativado. Reative para adicionar pessoa.</p>;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(pessoas) => <FormularioDaPessoa dono={{ papel: 'fornecedor', id, nome, ativo }} telefoneInicial={pessoas.length === 0 ? (telefone ?? '') : ''} />}
    </Consulta>
  );
}

export default function NovaPessoaDoFornecedor() {
  const id = useSearchParams().get('fornecedor');
  if (!id) return <FornecedorNaoEncontrado />;
  return (
    <AbrirFornecedor key={id} id={id}>
      {(fornecedor) => <ComTelefone fornecedor={fornecedor} />}
    </AbrirFornecedor>
  );
}

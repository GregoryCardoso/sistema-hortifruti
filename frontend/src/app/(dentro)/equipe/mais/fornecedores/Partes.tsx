import { useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { fornecedorSumiu, METODOS } from '@/lib/contaDoFornecedor';
import { diaEMes } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { FORNECEDORES } from '@/lib/telas';
import { buscarFornecedor, verContaDoFornecedor } from '@/services/api';
import type { ContaDoFornecedor, Fornecedor, PagamentoAoFornecedor } from '@/types/api';

export const FornecedorNaoEncontrado = () => <NaoEncontrado texto="Fornecedor não encontrado." caminho={FORNECEDORES} acao="Ver fornecedores" />;

// "R$ 800,00, Pix, 28/12, Tio"
export const textoDoPagamento = ({ valorCentavos, metodo, pagoEm, lancadoPor }: PagamentoAoFornecedor) => `${reais(valorCentavos)}, ${METODOS[metodo]}, ${diaEMes(pagoEm)}, ${lancadoPor}`;

// O cadastro para os formulários dele e das pessoas dele.
export function AbrirFornecedor({ id, children }: { id: string; children: (fornecedor: Fornecedor, verComoFicou: () => Promise<void>) => ReactNode }) {
  const consulta = useQuery({ queryKey: ['formulario-do-fornecedor', id], queryFn: ({ signal }) => buscarFornecedor(id, signal), ...SO_AO_ABRIR });
  if (fornecedorSumiu(consulta.error)) return <FornecedorNaoEncontrado />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(fornecedor) => (
        // A chave recomeça o formulário quando "Ver como ficou" traz o fornecedor de novo.
        <Fragment key={consulta.dataUpdatedAt}>{children(fornecedor, async () => void (await consulta.refetch({ throwOnError: true })))}</Fragment>
      )}
    </Consulta>
  );
}

// A conta de um mês para os formulários: buscada ao abrir, e nunca com eles abertos. `mes` vazio é o de hoje; `null` não busca.
export const useContaAoAbrir = (id: string, mes: string | null) =>
  useQuery({ queryKey: ['formulario-da-conta', id, mes], queryFn: ({ signal }) => verContaDoFornecedor(id, mes ?? '', signal), enabled: mes !== null, ...SO_AO_ABRIR });

export function AbrirConta({ id, mes, children }: { id: string; mes: string; children: (conta: ContaDoFornecedor) => ReactNode }) {
  const consulta = useContaAoAbrir(id, mes);
  if (fornecedorSumiu(consulta.error)) return <FornecedorNaoEncontrado />;
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {children}
    </Consulta>
  );
}

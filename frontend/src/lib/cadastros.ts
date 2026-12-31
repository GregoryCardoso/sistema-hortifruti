import { useQuery } from '@tanstack/react-query';
import { FINANCEIRO, LISTA } from '@/lib/catalogo';
import { buscarCliente, buscarFornecedor, listarClientes, listarEquipe, listarFornecedores, listarPessoasDoCliente, listarPessoasDoFornecedor, verContaDoFornecedor } from '@/services/api';

const CLIENTES = ['clientes'];
const FORNECEDORES = ['fornecedores'];
const EQUIPE = ['equipe'];

export const useClientes = () => useQuery({ queryKey: CLIENTES, queryFn: ({ signal }) => listarClientes(signal), ...LISTA });
export const useCliente = (id: string) =>
  useQuery({ queryKey: [...CLIENTES, id], queryFn: ({ signal }) => buscarCliente(id, signal), ...LISTA });

export const useFornecedores = () => useQuery({ queryKey: FORNECEDORES, queryFn: ({ signal }) => listarFornecedores(signal), ...LISTA });
export const useFornecedor = (id: string) =>
  useQuery({ queryKey: [...FORNECEDORES, id], queryFn: ({ signal }) => buscarFornecedor(id, signal), ...LISTA });
// `mes` vazio é o de hoje. Começa pela mesma chave da lista: o que muda uma muda a outra.
export const useContaDoFornecedor = (id: string, mes: string) =>
  useQuery({ queryKey: [...FORNECEDORES, id, 'conta', mes], queryFn: ({ signal }) => verContaDoFornecedor(id, mes, signal), ...LISTA });

export const useEquipe = () => useQuery({ queryKey: EQUIPE, queryFn: ({ signal }) => listarEquipe(signal), ...LISTA });
export const usePessoasDoCliente = (id: string) =>
  useQuery({ queryKey: [...CLIENTES, id, 'pessoas'], queryFn: ({ signal }) => listarPessoasDoCliente(id, signal), ...LISTA });
export const usePessoasDoFornecedor = (id: string) =>
  useQuery({ queryKey: [...FORNECEDORES, id, 'pessoas'], queryFn: ({ signal }) => listarPessoasDoFornecedor(id, signal), ...LISTA });

// Vale para a lista, cada cliente aberto e as pessoas dele, que começam pela mesma chave.
export const MUDA_COM_CLIENTE = [CLIENTES];
// A lista, com o que falta pagar, a conta e as pessoas de cada um. Também mudam com o preço de compra, a coleta e a anulação.
export const MUDA_COM_FORNECEDOR = [FORNECEDORES, FINANCEIRO];
export const MUDA_COM_EQUIPE = [EQUIPE];

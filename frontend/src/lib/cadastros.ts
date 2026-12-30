import { useQuery } from '@tanstack/react-query';
import { LISTA } from '@/lib/catalogo';
import { buscarCliente, listarClientes, listarEquipe, listarFornecedores, listarPessoasDoCliente } from '@/services/api';

const CLIENTES = ['clientes'];
const FORNECEDORES = ['fornecedores'];
const EQUIPE = ['equipe'];

export const useClientes = () => useQuery({ queryKey: CLIENTES, queryFn: ({ signal }) => listarClientes(signal), ...LISTA });
export const useCliente = (id: string) =>
  useQuery({ queryKey: [...CLIENTES, id], queryFn: ({ signal }) => buscarCliente(id, signal), ...LISTA });

export const useFornecedores = () => useQuery({ queryKey: FORNECEDORES, queryFn: ({ signal }) => listarFornecedores(signal), ...LISTA });

export const useEquipe = () => useQuery({ queryKey: EQUIPE, queryFn: ({ signal }) => listarEquipe(signal), ...LISTA });
export const usePessoasDoCliente = (id: string) =>
  useQuery({ queryKey: [...CLIENTES, id, 'pessoas'], queryFn: ({ signal }) => listarPessoasDoCliente(id, signal), ...LISTA });

// Vale para a lista, cada cliente aberto e as pessoas dele, que começam pela mesma chave.
export const MUDA_COM_CLIENTE = [CLIENTES];
export const MUDA_COM_FORNECEDOR = [FORNECEDORES];
export const MUDA_COM_EQUIPE = [EQUIPE];

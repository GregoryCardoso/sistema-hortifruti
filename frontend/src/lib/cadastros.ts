import { useQuery } from '@tanstack/react-query';
import { LISTA } from '@/lib/catalogo';
import { buscarCliente, listarClientes } from '@/services/api';

const CLIENTES = ['clientes'];

export const useClientes = () => useQuery({ queryKey: CLIENTES, queryFn: ({ signal }) => listarClientes(signal), ...LISTA });
export const useCliente = (id: string) =>
  useQuery({ queryKey: [...CLIENTES, id], queryFn: ({ signal }) => buscarCliente(id, signal), ...LISTA });

// Vale para a lista e para cada cliente aberto, que começa pela mesma chave. O endereço aparece nos dois.
export const MUDA_COM_CLIENTE = [CLIENTES];

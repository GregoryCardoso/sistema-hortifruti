import { useQuery } from '@tanstack/react-query';
import { LISTA } from '@/lib/catalogo';
import { listarClientesParaPedir, verCatalogoDoCliente, verOpcoesDoCliente } from '@/services/api';

const PEDIR_PARA = ['pedir-para'];
export const useClientesParaPedir = () => useQuery({ queryKey: PEDIR_PARA, queryFn: ({ signal }) => listarClientesParaPedir(signal), ...LISTA });

// Só na memória, nunca no aparelho: o preço é de cada cliente.
export const consultaDoCatalogoDe = (clienteId: string) => ({
  queryKey: [...PEDIR_PARA, clienteId, 'catalogo'], queryFn: ({ signal }: { signal: AbortSignal }) => verCatalogoDoCliente(clienteId, signal), ...LISTA,
});
export const consultaDasOpcoesDe = (clienteId: string) => ({
  queryKey: [...PEDIR_PARA, clienteId, 'opcoes'], queryFn: ({ signal }: { signal: AbortSignal }) => verOpcoesDoCliente(clienteId, signal), ...LISTA,
});

import type { Papel } from '@/types/api';

export const NOME_DO_PAPEL: Record<Papel, string> = { admin: 'Administrador', funcionario: 'Funcionário', cliente: 'Cliente', fornecedor: 'Fornecedor' };
// Só a equipe tem fila de envios e papel que se troca. Nunca "não é cliente": o fornecedor também não é.
export const ehDaEquipe = (papel: Papel | undefined): boolean => papel === 'admin' || papel === 'funcionario';

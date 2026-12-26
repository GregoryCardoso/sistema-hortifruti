import type { Papel, Usuario } from '@/types/api';

// Quem entrou por último neste aparelho, para abrir o menu sem internet. Não dá acesso a nada: a API confere tudo.
// Nunca guardar aqui telefone, senha, token ou dado de cliente.
const CHAVE = 'quem-entrou';
// A mesma validade da sessão.
const VALIDADE_MS = 30 * 24 * 60 * 60 * 1000;
const PAPEIS: Papel[] = ['admin', 'funcionario', 'cliente'];

// O navegador pode bloquear o armazenamento. Aí o app só deixa de abrir sem internet.
function tentar<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

function interpretar(texto: string | null): Usuario | null {
  const { usuario, em } = JSON.parse(texto ?? 'null') ?? {};
  // O valor absoluto também recusa data muito à frente, de relógio errado ou texto adulterado.
  const noPrazo = typeof em === 'number' && Math.abs(Date.now() - em) <= VALIDADE_MS;
  if (!noPrazo || typeof usuario?.id !== 'string' || typeof usuario.nome !== 'string') return null;
  if (!PAPEIS.includes(usuario.papel)) return null;
  return { id: usuario.id, nome: usuario.nome, papel: usuario.papel };
}

export const lerGuardado = (): Usuario | null => tentar(() => interpretar(localStorage.getItem(CHAVE)));

export function guardar({ id, nome, papel }: Usuario): void {
  tentar(() => localStorage.setItem(CHAVE, JSON.stringify({ usuario: { id, nome, papel }, em: Date.now() })));
}

export function esquecer(): void {
  tentar(() => localStorage.removeItem(CHAVE));
}

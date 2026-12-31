import { apagarDeOutros, desistirDaSaida, noPrazo, tentar } from '@/lib/aparelho';
import type { Papel, Usuario } from '@/types/api';

// Quem entrou por último neste aparelho, para abrir o menu sem internet. Não dá acesso a nada: a API confere tudo.
// Nunca guardar aqui telefone, senha, token ou dado de cliente.
const CHAVE = 'quem-entrou';
const PAPEIS: Papel[] = ['admin', 'funcionario', 'cliente', 'fornecedor'];

function interpretar(texto: string | null): Usuario | null {
  const { usuario, em } = JSON.parse(texto ?? 'null') ?? {};
  if (!noPrazo(em) || typeof usuario?.id !== 'string' || typeof usuario.nome !== 'string') return null;
  if (!PAPEIS.includes(usuario.papel)) return null;
  return { id: usuario.id, nome: usuario.nome, papel: usuario.papel };
}

export const lerGuardado = (): Usuario | null => tentar(() => interpretar(localStorage.getItem(CHAVE)));

// O que outra pessoa deixou neste aparelho sai aqui.
export function guardar({ id, nome, papel }: Usuario): void {
  tentar(() => localStorage.setItem(CHAVE, JSON.stringify({ usuario: { id, nome, papel }, em: Date.now() })));
  apagarDeOutros(id);
  desistirDaSaida();
}

export function esquecer(): void {
  tentar(() => localStorage.removeItem(CHAVE));
}

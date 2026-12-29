// O que fica no aparelho entre uma abertura e outra, sempre com o id de quem entrou: nunca é lido para outra pessoa.
// Coisa nova entra nesta lista, para também ser apagada ao sair e quando outra pessoa entra.
const CHAVES = ['catalogo', 'rascunho'] as const;
type Chave = (typeof CHAVES)[number];
type Guardado<T> = { valor: T; em: number };

// A mesma validade da sessão.
const VALIDADE_MS = 30 * 24 * 60 * 60 * 1000;

// O navegador pode bloquear o armazenamento, ou ele pode estar cheio. Aí o app só deixa de guardar.
export function tentar<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

// O valor absoluto também recusa data muito à frente, de relógio errado ou texto adulterado.
export const noPrazo = (em: unknown): em is number => typeof em === 'number' && Math.abs(Date.now() - em) <= VALIDADE_MS;

const abrir = (chave: Chave) => JSON.parse(localStorage.getItem(chave) ?? 'null') ?? {};

// `serve` confere o formato: o texto pode ser de uma versão antiga do app.
export function ler<T>(chave: Chave, usuarioId: string, serve: (valor: unknown) => valor is T): Guardado<T> | null {
  return tentar(() => {
    const { usuarioId: dono, em, valor } = abrir(chave);
    if (dono !== usuarioId || !noPrazo(em) || !serve(valor)) return null;
    // Data à frente, de relógio que foi acertado depois, faria o app achar que não precisa atualizar.
    return { valor, em: Math.min(em, Date.now()) };
  });
}

// Diz se guardou. A marca de quem tocou em "Sair" continua: quem decide é a próxima resposta da sessão.
export function salvar(chave: Chave, usuarioId: string, valor: unknown): boolean {
  const marcado = tentar(() => {
    const { usuarioId: dono, saindo } = abrir(chave);
    return dono === usuarioId && saindo === true;
  });
  const guardou = tentar(() => {
    localStorage.setItem(chave, JSON.stringify({ usuarioId, em: Date.now(), ...(marcado && { saindo: true }), valor }));
    return true;
  });
  return guardou === true;
}

export const apagar = (chave: Chave): void => void tentar(() => localStorage.removeItem(chave));

// Texto estragado não diz de quem é, e também sai.
export function apagarDeOutros(usuarioId: string): void {
  for (const chave of CHAVES) if (tentar(() => abrir(chave).usuarioId) !== usuarioId) apagar(chave);
}

// No toque em "Sair", antes de saber se deu certo. O catálogo tem cópia no servidor e já sai. O rascunho só existe aqui: fica marcado.
export function comecarSaida(): void {
  apagar('catalogo');
  tentar(() => {
    const guardado = abrir('rascunho');
    if (guardado.usuarioId) localStorage.setItem('rascunho', JSON.stringify({ ...guardado, saindo: true }));
  });
}

// A pessoa continua dentro: a saída não valeu.
export function desistirDaSaida(): void {
  tentar(() => {
    const { saindo, ...guardado } = abrir('rascunho');
    if (saindo) localStorage.setItem('rascunho', JSON.stringify(guardado));
  });
}

// Não há sessão: se a pessoa tinha tocado em "Sair", a saída valeu.
export function terminarSaida(): void {
  if (tentar(() => abrir('rascunho').saindo) === true) apagar('rascunho');
}

export function apagarTudo(): void {
  CHAVES.forEach(apagar);
}

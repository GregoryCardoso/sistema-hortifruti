// O que fica no aparelho entre uma abertura e outra, sempre com o id de quem entrou: nunca é lido para outra pessoa.
// `rascunho` é o pedido do próprio cliente. A equipe tem um por cliente que escolheu.
// Coisa nova entra aqui e em `chaves`, para também ser apagada ao sair e quando outra pessoa entra.
export type ChaveDoRascunho = 'rascunho' | `rascunho:${string}`;
type Chave = 'catalogo' | 'coleta' | 'opcoes-da-coleta' | 'fornecedores-do-dia' | 'entregas' | ChaveDoRascunho;
type Guardado<T> = { valor: T; em: number };

// As listas vistas por último, que têm original no servidor: o catálogo, do cliente, e a coleta, da equipe. E os fornecedores que ela usou no dia, só um atalho.
const COPIAS: Chave[] = ['catalogo', 'coleta', 'fornecedores-do-dia'];
// Também têm original no servidor, mas sem elas não se lança nem se entrega sem internet, que é quando a saída falha.
const SEM_INTERNET: Chave[] = ['opcoes-da-coleta', 'entregas'];
// As da equipe têm endereço e pedido de vários clientes: não ficam no aparelho de quem perdeu o acesso. O catálogo é só do próprio cliente, e espera por ele.
const DA_EQUIPE: Chave[] = ['coleta', 'fornecedores-do-dia', ...SEM_INTERNET];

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

export const ehChaveDoRascunho = (chave: unknown): chave is ChaveDoRascunho => typeof chave === 'string' && (chave === 'rascunho' || chave.startsWith('rascunho:'));
// Os que estão no aparelho agora, de quem forem. Outra aba pode ter criado mais algum.
export const rascunhos = (): ChaveDoRascunho[] => tentar(() => Object.keys(localStorage).filter(ehChaveDoRascunho)) ?? [];
// Só saem do aparelho quando se sabe que a saída valeu.
const esperamASaida = (): Chave[] => [...SEM_INTERNET, ...rascunhos()];
const chaves = (): Chave[] => [...COPIAS, ...esperamASaida()];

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
  for (const chave of chaves()) if (tentar(() => abrir(chave).usuarioId) !== usuarioId) apagar(chave);
}

// No toque em "Sair", antes de saber se deu certo. As listas já saem. Os rascunhos, que só existem aqui, e o que serve sem internet ficam marcados.
export function comecarSaida(): void {
  COPIAS.forEach(apagar);
  for (const chave of esperamASaida()) {
    tentar(() => {
      const guardado = abrir(chave);
      if (guardado.usuarioId) localStorage.setItem(chave, JSON.stringify({ ...guardado, saindo: true }));
    });
  }
}

// A pessoa continua dentro: a saída não valeu.
export function desistirDaSaida(): void {
  for (const chave of esperamASaida()) {
    tentar(() => {
      const { saindo, ...guardado } = abrir(chave);
      if (saindo) localStorage.setItem(chave, JSON.stringify(guardado));
    });
  }
}

// O servidor disse que não há sessão: a pessoa foi desativada, a sessão venceu ou a saída valeu. As cópias da equipe saem sempre.
// O rascunho só existe aqui: sai se ela tinha tocado em "Sair" e, se não, espera por ela. A fila, em lib/fila.ts, espera sempre.
export function terminarSaida(): void {
  DA_EQUIPE.forEach(apagar);
  for (const chave of esperamASaida()) if (tentar(() => abrir(chave).saindo) === true) apagar(chave);
}

export function apagarTudo(): void {
  chaves().forEach(apagar);
}

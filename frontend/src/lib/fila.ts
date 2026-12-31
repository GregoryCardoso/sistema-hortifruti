import { skipToken, useQuery, type QueryClient } from '@tanstack/react-query';
import Dexie, { liveQuery, type Table } from 'dexie';
import { useEffect, useState } from 'react';
import { conferirSessao, reverSessao } from '@/lib/sessao';
import { ApiRequestError, semResposta, sessaoPerdida } from '@/services/api';
import type { Papel } from '@/types/api';

// O que foi feito no aparelho e ainda não chegou ao servidor. Não sabe do que se trata: quem sabe é cada tipo, em lib/tiposDeEnvio.ts.
// Toda leitura e toda mudança pedem de quem é. Sair da conta não apaga nada daqui.
export type Envio = {
  // A ordem em que entrou, dada pelo aparelho.
  ordem?: number;
  // O mesmo que vai para a API: é ele que impede gravar duas vezes.
  id: string;
  pessoaId: string;
  tipo: string;
  // O que a pessoa lê.
  texto: string;
  // O que o tipo envia. Aceita Blob. Pode ter sido gravado por uma versão anterior do app.
  corpo: unknown;
  // A hora do toque, pelo relógio do aparelho.
  em: number;
  desfeito: boolean;
  situacao: 'aguardando' | 'recusado' | 'enviado';
  // Só em `recusado`.
  erro: string | null;
  // Só em `recusado`: o código que a API deu.
  codigo?: string | null;
  // Só em `recusado`: o servidor guardou, e ainda conta.
  gravado?: boolean;
  // Quantas vezes o corpo foi trocado por `refazer`.
  vez?: number;
};
export type NovoEnvio = Pick<Envio, 'id' | 'pessoaId' | 'tipo' | 'texto' | 'corpo' | 'em'>;

export type TipoDeEnvio = {
  enviar(envio: { id: string; pessoaId: string; corpo: unknown; haSegundos: number; desfeito: boolean }): Promise<void>;
  // Busca de novo o que mudou. Se falhar, o enviado continua aparecendo como "já chegou".
  depois(client: QueryClient, pessoaId: string): Promise<void>;
  // Se Envios mostra "Desfazer".
  desfaz: boolean;
  // A explicação de "Tirar da lista", quando não foi gravado.
  aoTirar: string;
  // Vai depois dos outros: demorado, não pode segurar os que entraram depois dele.
  pesado?: boolean;
  // O que mais Envios diz sobre o item.
  dica?(envio: Envio, papel: Papel): string | null;
  // A tela em que o recusado é conferido antes de ir de novo, com `refazer`.
  conferir?(envio: Envio): { texto: string; caminho: string } | null;
};
export type TiposDeEnvio = Record<string, TipoDeEnvio>;

// Recusado, mas gravado: o servidor não aceitou desfazer. Quem lança este erro é o tipo.
export class JaGravado extends ApiRequestError {}

// Mais que isto sem o aparelho responder é como não ter onde guardar.
const PRAZO_DO_APARELHO_MS = 3000;
// O que se espera por outra aba, que o celular pode ter congelado no meio.
const PRAZO_DA_VEZ_MS = 20_000;
// Entre uma leitura que falhou e a próxima.
const RELER_MS = 5000;

type Banco = Dexie & { envios: Table<Envio, number> };
let banco: Banco | undefined;
// A versão 1 nunca é editada. Índice novo cria a versão 2; tipo ou campo novo, sem índice, não.
function abrir(): Banco {
  if (!banco) {
    // `strict`: só diz que guardou depois de estar no disco.
    banco = new Dexie('fila', { chromeTransactionDurability: 'strict' }) as Banco;
    banco.version(1).stores({ envios: '++ordem, &id, pessoaId' });
  }
  return banco;
}

async function noAparelho<T>(fn: (aberto: Banco) => PromiseLike<T>): Promise<T> {
  const usado = abrir();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, recusar) => {
    relogio = setTimeout(() => recusar(new Error('O aparelho não respondeu.')), PRAZO_DO_APARELHO_MS);
  });
  try {
    return await Promise.race([fn(usado), prazo]);
  } catch (err) {
    // O que não abriu continuaria falhando para sempre. O próximo uso abre outro.
    if (banco === usado && !usado.isOpen()) {
      banco = undefined;
      usado.close();
    }
    throw err;
  } finally {
    clearTimeout(relogio);
  }
}

const envioDe = ({ envios }: Banco, pessoaId: string) => envios.where('pessoaId').equals(pessoaId).sortBy('ordem');
const lerFila = (pessoaId: string) => noAparelho((aberto) => envioDe(aberto, pessoaId));

// Lê e muda na mesma transação. O de outra pessoa é como se não existisse.
function comEnvio<T>(id: string, pessoaId: string, fn: (envio: Envio | undefined, envios: Table<Envio, number>) => Promise<T>): Promise<T> {
  return noAparelho((aberto) =>
    aberto.transaction('rw', aberto.envios, async () => {
      const achado = await aberto.envios.get({ id });
      return fn(achado?.pessoaId === pessoaId ? achado : undefined, aberto.envios);
    })
  );
}

// Pede ao navegador que não apague os dados por falta de espaço. Nada depende da resposta.
let pediu = false;
function pedirParaManter(): void {
  if (pediu) return;
  pediu = true;
  void navigator.storage?.persist?.().catch(() => {});
}

// Devolve `false` se não conseguiu, sem lançar erro. Depois do prazo ainda pode guardar: quem enviar por outro caminho usa o mesmo `id`.
export async function colocar(novo: NovoEnvio): Promise<boolean> {
  try {
    await noAparelho(({ envios }) => envios.add({ ...novo, desfeito: false, situacao: 'aguardando', erro: null }));
  } catch {
    return false;
  }
  pedirParaManter();
  return true;
}

// Marca, sem apagar: uma resposta perdida pode já ter sido gravada. Devolve `false` se já chegou.
export const desfazer = (id: string, pessoaId: string): Promise<boolean> =>
  comEnvio(id, pessoaId, async (envio, envios) => {
    if (!envio || envio.situacao === 'enviado') return false;
    await envios.update(envio.ordem!, { desfeito: true });
    return true;
  });

// Os recusados voltam a esperar.
export const tentarDeNovo = (pessoaId: string): Promise<void> =>
  noAparelho(({ envios }) =>
    envios
      .where('pessoaId')
      .equals(pessoaId)
      .and(({ situacao }) => situacao === 'recusado')
      .modify({ situacao: 'aguardando', erro: null, codigo: null, gravado: false })
      .then(() => {})
  );

// O recusado volta a esperar com outro corpo. O `id` e a hora são os mesmos: se o primeiro envio tinha chegado, a API devolve o gravado.
// Devolve `false` se não há o que refazer.
export const refazer = (id: string, pessoaId: string, corpo: unknown): Promise<boolean> =>
  comEnvio(id, pessoaId, async (envio, envios) => {
    if (envio?.situacao !== 'recusado') return false;
    await envios.update(envio.ordem!, { corpo, vez: (envio.vez ?? 0) + 1, situacao: 'aguardando', erro: null, codigo: null, gravado: false });
    return true;
  });

// Só o recusado sai. O que espera não se perde.
export const tirar = (id: string, pessoaId: string): Promise<void> =>
  comEnvio(id, pessoaId, async (envio, envios) => {
    if (envio?.situacao === 'recusado') await envios.delete(envio.ordem!);
  });

// Os envios só dessa pessoa, em ordem, também com mudança em outra aba. `undefined` enquanto não foi lida ou se a leitura falhar.
export function useFila(pessoaId: string | null): Envio[] | undefined {
  const [lida, setLida] = useState<{ pessoaId: string; envios?: Envio[] }>();
  useEffect(() => {
    if (pessoaId === null) return;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    let assinatura: { unsubscribe(): void } | undefined;
    const assinar = () => {
      assinatura?.unsubscribe();
      assinatura = liveQuery(() => envioDe(abrir(), pessoaId).catch(() => undefined)).subscribe((envios) => {
        setLida({ pessoaId, envios });
        // A assinatura que falhou não é avisada das mudanças.
        if (!envios) relogio = setTimeout(assinar, RELER_MS);
      });
    };
    assinar();
    return () => {
      clearTimeout(relogio);
      assinatura?.unsubscribe();
    };
  }, [pessoaId]);
  return lida && lida.pessoaId === pessoaId ? lida.envios : undefined;
}

// O que está sendo enviado agora e a falha da última rodada. Só na memória desta aba: se o app fechar no meio, o item continua esperando.
type Andamento = { enviando: string | null; falha: Error | null };
const PARADA: Andamento = { enviando: null, falha: null };
const ANDAMENTO = ['andamento-da-fila'];
export function useAndamentoDaFila(): Andamento {
  return useQuery<Andamento>({ queryKey: ANDAMENTO, queryFn: skipToken, gcTime: Infinity }).data ?? PARADA;
}

const daConta = (err: unknown) => sessaoPerdida(err) || (err instanceof ApiRequestError && err.code === 'OUTRA_PESSOA');
// Parou porque a API não reconheceu a pessoa. A sessão já está sendo conferida: enviar de novo na resposta dela poderia repetir sem fim.
export const parouPelaConta = (client: QueryClient): boolean => daConta(client.getQueryData<Andamento>(ANDAMENTO)?.falha);

// Quanto tempo faz, pelo relógio do aparelho. Contado a cada tentativa. Relógio atrasado no meio daria negativo.
export const segundosDesde = (em: number): number => Math.max(0, Math.round((Date.now() - em) / 1000));

// Só a API recusa. Página de Wi-Fi no lugar dela (`RESPOSTA_INVALIDA`) e defeito do servidor não descartam nada.
export const recusou = (err: unknown): err is ApiRequestError =>
  err instanceof ApiRequestError && err.code !== 'RESPOSTA_INVALIDA' && err.status !== undefined && err.status >= 400 && err.status < 500 && ![408, 429].includes(err.status) && !daConta(err);

// Um por vez, do mais antigo para o mais novo, com os pesados por último. Relê a cada volta, para pegar o que entrou no meio.
async function rodada(client: QueryClient, pessoaId: string, tipos: TiposDeEnvio): Promise<void> {
  const andar = (enviando: string | null, falha?: Error | null) =>
    client.setQueryData<Andamento>(ANDAMENTO, (atual = PARADA) => ({ enviando, falha: falha === undefined ? atual.falha : falha }));
  const tentados = new Set<string>();
  // Desfeito ou refeito no meio, o mesmo item vai de novo.
  const tentativa = ({ id, desfeito, vez = 0 }: Envio) => `${id} ${desfeito} ${vez}`;
  let falha: Error | null = null;
  let parou = false;
  // Um pesado sem resposta para a rodada antes do fim. O que já chegou não espera por ele para sair da fila.
  let porTirar = true;
  try {
    while (!parou) {
      const faltam = (await lerFila(pessoaId)).filter((e) => e.situacao === 'aguardando' && Object.hasOwn(tipos, e.tipo) && !tentados.has(tentativa(e)));
      const leve = faltam.find((e) => !tipos[e.tipo].pesado);
      const envio = leve ?? faltam[0];
      if (!envio) break;
      if (leve) porTirar = true;
      else if (porTirar) {
        porTirar = false;
        await tirarEnviados(client, pessoaId, tipos);
        continue;
      }
      tentados.add(tentativa(envio));
      const { id, tipo, corpo, em, desfeito } = envio;
      andar(id);
      let mudanca: Partial<Envio> | null = { situacao: 'enviado', erro: null };
      try {
        await tipos[tipo].enviar({ id, pessoaId, corpo, haSegundos: segundosDesde(em), desfeito });
      } catch (err) {
        if (recusou(err)) mudanca = { situacao: 'recusado', erro: err.message, codigo: err.code, gravado: err instanceof JaGravado };
        else {
          mudanca = null;
          falha = err as Error;
          parou = daConta(err) || semResposta(falha);
          conferirSessao(client, err);
          if (daConta(err) && !sessaoPerdida(err)) reverSessao(client);
        }
      }
      // Se foi desfeito, ou refeito em outra aba, durante o envio, a resposta é de antes disso: o item fica como está e vai de novo.
      if (mudanca) {
        await comEnvio(id, pessoaId, async (atual, envios) => {
          if (atual && tentativa(atual) === tentativa(envio)) await envios.update(atual.ordem!, mudanca);
        });
      }
    }
  } finally {
    andar(null, falha);
  }
  if (!parou) await tirarEnviados(client, pessoaId, tipos);
}

// O que chegou só sai daqui depois de aparecer na lista nova. Se ela não vier, fica para a próxima rodada, sem enviar outra vez.
async function tirarEnviados(client: QueryClient, pessoaId: string, tipos: TiposDeEnvio): Promise<void> {
  const enviados = (await lerFila(pessoaId)).filter(({ situacao, tipo }) => situacao === 'enviado' && Object.hasOwn(tipos, tipo));
  for (const tipo of new Set(enviados.map((e) => e.tipo))) {
    try {
      await tipos[tipo].depois(client, pessoaId);
    } catch {
      continue;
    }
    await noAparelho(({ envios }) => envios.bulkDelete(enviados.filter((e) => e.tipo === tipo).map((e) => e.ordem!)));
  }
}

// Uma aba por vez. Só evita trabalho repetido: quem impede gravar duas vezes é o `id`, na API.
async function comAVez(fn: () => Promise<void>): Promise<void> {
  const { locks } = navigator;
  if (!locks) return fn();
  const desistir = new AbortController();
  const prazo = setTimeout(() => desistir.abort(), PRAZO_DA_VEZ_MS);
  let veio = false;
  try {
    await locks.request('fila', { signal: desistir.signal }, () => {
      veio = true;
      clearTimeout(prazo);
      return fn();
    });
  } catch (err) {
    if (veio) throw err;
    await fn();
  } finally {
    clearTimeout(prazo);
  }
}

// Nesta aba, uma rodada de cada vez e no máximo uma marcada para depois dela. A marcada ainda vai ler a fila: vale por todas.
type DaAba = { ultima: Promise<void>; andando: string | null; marcada: { pessoaId: string; vez: Promise<void> } | null };
const abas = new WeakMap<QueryClient, DaAba>();

// Nunca falha: o que não foi continua na fila. Chamar só com a pessoa confirmada pelo servidor.
// `automatico` é o que ninguém pediu: com uma rodada da mesma pessoa em andamento, não marca outra, que só repetiria o que acabou de falhar.
// O que a pessoa grava nesse meio tempo marca a sua, e a rodada de outra pessoa não conta.
export function enviarFila(client: QueryClient, pessoaId: string, tipos: TiposDeEnvio, automatico = false): Promise<void> {
  const aba = abas.get(client) ?? { ultima: Promise.resolve(), andando: null, marcada: null };
  abas.set(client, aba);
  if (aba.marcada?.pessoaId === pessoaId) return aba.marcada.vez;
  if (automatico && !aba.marcada && aba.andando === pessoaId) return aba.ultima;
  const vez = aba.ultima
    .then(() =>
      comAVez(() => {
        if (aba.marcada?.vez === vez) aba.marcada = null;
        aba.andando = pessoaId;
        return rodada(client, pessoaId, tipos).finally(() => (aba.andando = null));
      })
    )
    .catch(() => {});
  aba.marcada = { pessoaId, vez };
  aba.ultima = vez;
  return vez;
}

// Sorteio com semente fixa: duas abas, rede ruim, desfazer e app reaberto a qualquer hora. O servidor falso guarda por `id`, como o de verdade.
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { QueryClient } from '@tanstack/react-query';
import Dexie from 'dexie';
import { afterEach, expect, test, vi } from 'vitest';
import type { TipoDeEnvio } from './fila';

type Recebido = Parameters<TipoDeEnvio['enviar']>[0];

async function abrirAba() {
  vi.resetModules();
  Dexie.dependencies.indexedDB = indexedDB;
  const fila = await import('./fila');
  const { ApiRequestError } = await import('@/services/api');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { ...fila, client, erro: (code: string, status?: number) => new ApiRequestError({ code, status, message: code }) };
}
function sorteador(semente: number) {
  let s = semente;
  return (ate: number) => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return (s >>> 8) % ate;
  };
}
const pausa = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => vi.unstubAllGlobals());

for (const comTrava of [true, false]) {
  test(`${comTrava ? 'com' : 'sem'} navigator.locks, 25 sorteios: nada se perde, nada duplica, e só o desfeito entra anulado`, async () => {
    if (!comTrava) vi.stubGlobal('navigator', {});
    for (let semente = 1; semente <= 25; semente += 1) {
      vi.stubGlobal('indexedDB', new IDBFactory());
      const sorte = sorteador(semente);
      const gravados = new Map<string, { vezes: number; anulado: boolean; pessoaId: string }>();
      let ruim = true;
      const abas = [await abrirAba(), await abrirAba()];
      const tiposDe = (aba: (typeof abas)[number]) => ({
        carta: {
          desfaz: true,
          aoTirar: '',
          async enviar({ id, pessoaId, desfeito }: Recebido) {
            await pausa(sorte(3));
            const caso = ruim ? sorte(9) : 8;
            if (caso === 0) throw aba.erro('SEM_CONEXAO');
            if (caso === 1) throw aba.erro('ERRO', 500);
            if (caso === 2) throw aba.erro('RESPOSTA_INVALIDA', [200, 404][sorte(2)]);
            const atual = gravados.get(id) ?? { vezes: 0, anulado: false, pessoaId };
            if (!gravados.has(id)) gravados.set(id, { ...atual, vezes: atual.vezes + 1 });
            // Gravou, e a resposta se perdeu. Ou caiu entre gravar e anular.
            if (caso === 3) throw aba.erro('SEM_CONEXAO');
            if (desfeito) gravados.get(id)!.anulado = true;
            if (caso === 4) throw aba.erro('TEMPO_ESGOTADO');
          },
          async depois() {
            if (ruim && sorte(3) === 0) throw aba.erro('SEM_CONEXAO');
          },
        },
      });
      const enviar = (aba: (typeof abas)[number], pessoaId = 'rui') => aba.enviarFila(aba.client, pessoaId, tiposDe(aba));
      const postos: string[] = [];
      const desfeitos = new Set<string>();
      const indo: Promise<unknown>[] = [];
      for (let passo = 0; passo < 30; passo += 1) {
        const qual = sorte(2);
        const acao = sorte(6);
        if (acao <= 1) {
          const id = `${semente}-${passo}`;
          expect(await abas[qual].colocar({ id, pessoaId: sorte(4) === 0 ? 'ana' : 'rui', tipo: 'carta', texto: id, corpo: { id }, em: Date.now() })).toBe(true);
          postos.push(id);
        } else if (acao === 2 && postos.length > 0) {
          const id = postos[sorte(postos.length)];
          for (const pessoa of ['rui', 'ana']) if (await abas[qual].desfazer(id, pessoa)) desfeitos.add(id);
        } else if (acao === 3) {
          // Recarrega a aba. A anterior ainda termina o que tinha começado, como um pedido que já saiu.
          abas[qual] = await abrirAba();
        } else indo.push(enviar(abas[qual]));
      }
      await Promise.all(indo);
      ruim = false;
      expect([...gravados.values()].filter(({ pessoaId }) => pessoaId !== 'rui')).toEqual([]);
      for (const pessoa of ['rui', 'ana']) await enviar(abas[0], pessoa);
      await enviar(abas[1]);
      expect([semente, [...gravados.keys()].sort()]).toEqual([semente, [...postos].sort()]);
      expect([semente, [...gravados].filter(([, { vezes }]) => vezes !== 1)]).toEqual([semente, []]);
      expect([semente, [...gravados].filter(([, { anulado }]) => anulado).map(([id]) => id).sort()]).toEqual([semente, [...desfeitos].sort()]);
      const banco = await new Dexie('fila').open();
      expect([semente, await banco.table('envios').count()]).toEqual([semente, 0]);
      banco.close();
    }
  }, 60_000);
}

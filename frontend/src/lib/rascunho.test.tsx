// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import QueryProvider from '@/components/QueryProvider';
import { guardar } from './quemEntrou';
import { useRascunho, useRascunhosAbertos } from './rascunho';

const ANA = { id: 'a', nome: 'Ana', papel: 'cliente' as const };
const CAIXA = { produtoUnidadeId: 'cx', nome: 'Tomate', unidade: 'Caixa' };
const KG = { produtoUnidadeId: 'kg', nome: 'Tomate', unidade: 'Kg' };
const GILO = { nome: 'gilo', unidadeId: 'u1', unidade: 'Caixa', aceitaFracao: false, quantidade: 2, observacao: '' };
const salvo = () => JSON.parse(localStorage.getItem('rascunho') ?? 'null');
const abrir = async (id = 'a') => {
  const { result } = renderHook(() => useRascunho(id, 'rascunho'), { wrapper: QueryProvider });
  // A memória avisa a tela logo depois, e não na hora.
  const fazer = async <T,>(fn: (r: ReturnType<typeof useRascunho>) => T): Promise<T> => {
    let saiu!: T;
    await act(async () => {
      saiu = fn(result.current);
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    return saiu;
  };
  return { fazer, atual: () => result.current.rascunho, estado: () => result.current };
};

beforeEach(() => guardar(ANA));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

test('nasce no primeiro item, guarda tudo com o dono, e some ao tirar o último', async () => {
  const { fazer, atual } = await abrir();
  await fazer((r) => r.definirQuantidade(CAIXA, null));
  expect([atual(), salvo()]).toEqual([null, null]);
  await fazer((r) => r.definirQuantidade(CAIXA, 1));
  const { id } = atual()!;
  await fazer((r) => r.definirQuantidade(KG, 2.5));
  await fazer((r) => r.definirQuantidade(CAIXA, 3));
  await fazer((r) => r.definirEntrega({ dataEntrega: '2026-12-28', observacao: 'x' }));
  const esperado = {
    id, dataEntrega: '2026-12-28', enderecoId: null, observacao: 'x', itens: [{ ...CAIXA, quantidade: 3 }, { ...KG, quantidade: 2.5 }], digitados: [], tentado: false, mudou: false,
  };
  expect(atual()).toEqual(esperado);
  expect(salvo()).toEqual({ usuarioId: 'a', em: expect.any(Number), valor: esperado });
  // Fechar o app e abrir de novo.
  cleanup();
  expect((await abrir()).atual()).toEqual(esperado);
  cleanup();
  expect((await abrir('b')).atual()).toBeNull();
  cleanup();
  const denovo = await abrir();
  await denovo.fazer((r) => r.definirQuantidade(CAIXA, null));
  await denovo.fazer((r) => r.definirQuantidade(KG, null));
  expect([denovo.atual(), salvo()]).toEqual([null, null]);
});

test('o id é o mesmo em toda tentativa, e mudar depois de tentar marca `mudou`; id de outro pedido é trocado', async () => {
  const { fazer, atual } = await abrir();
  await fazer((r) => r.definirQuantidade(CAIXA, 1));
  const { id } = atual()!;
  expect(await fazer((r) => r.marcarTentativa())).toMatchObject({ id, tentado: true, mudou: false });
  await fazer((r) => r.definirQuantidade(CAIXA, 2));
  expect(await fazer((r) => r.marcarTentativa())).toMatchObject({ id, tentado: true, mudou: true });
  await fazer((r) => r.recusar('outro', 'ID_JA_USADO'));
  expect(atual()!.id).toBe(id);
  await fazer((r) => r.recusar(id, 'ID_JA_USADO'));
  expect(atual()).toMatchObject({ tentado: false, mudou: false, itens: [{ quantidade: 2 }] });
  expect(atual()!.id).not.toBe(id);
});

test('concluir apaga só o mesmo pedido, e diz se ele mudou durante o envio', async () => {
  const { fazer, atual } = await abrir();
  await fazer((r) => r.definirQuantidade(CAIXA, 1));
  const enviado = (await fazer((r) => r.marcarTentativa()))!;
  expect(await fazer((r) => r.concluir({ ...enviado, id: 'outro' }))).toBe(false);
  expect(atual()).not.toBeNull();
  await fazer((r) => r.definirQuantidade(CAIXA, 2));
  expect(await fazer((r) => r.concluir(enviado))).toBe(true);
  expect([atual(), salvo()]).toEqual([null, null]);
});

test('segue a outra aba, e aba antiga não recria o rascunho de quem saiu', async () => {
  const { fazer, atual } = await abrir();
  await fazer((r) => r.definirQuantidade(CAIXA, 1));
  const guardado = salvo();
  localStorage.setItem('rascunho', JSON.stringify({ ...guardado, valor: { ...guardado.valor, observacao: 'da outra' } }));
  // Mesmo antes de o aviso chegar, a mudança parte do que a outra aba gravou.
  await fazer((r) => r.definirQuantidade(CAIXA, 2));
  expect(atual()).toMatchObject({ observacao: 'da outra', itens: [{ quantidade: 2 }] });
  localStorage.removeItem('rascunho');
  await fazer(() => window.dispatchEvent(new StorageEvent('storage', { key: 'rascunho' })));
  expect(atual()).toBeNull();
  for (const quem of [null, { ...ANA, id: 'b' }]) {
    localStorage.clear();
    if (quem) guardar(quem);
    await fazer((r) => r.definirQuantidade(CAIXA, 1));
    expect(salvo()).toBeNull();
  }
});

test('outra aba mudou ou enviou com a tela fechada nesta: ao voltar, mostra o que está no aparelho, que é o que vai', async () => {
  const client = new QueryClient();
  const montar = () =>
    renderHook(() => useRascunho('a', 'rascunho'), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  let tela = montar();
  act(() => tela.result.current.definirQuantidade(CAIXA, 3));
  await waitFor(() => expect(tela.result.current.rascunho?.itens[0].quantidade).toBe(3));
  const guardado = salvo();
  tela.unmount();
  localStorage.setItem('rascunho', JSON.stringify({ ...guardado, valor: { ...guardado.valor, itens: [{ ...CAIXA, quantidade: 10 }] } }));
  tela = montar();
  await waitFor(() => expect(tela.result.current.rascunho?.itens[0].quantidade).toBe(10));
  tela.unmount();
  localStorage.removeItem('rascunho');
  tela = montar();
  await waitFor(() => expect(tela.result.current.rascunho).toBeNull());
  // O que não coube no aparelho só existe na memória, e trocar de tela não o perde.
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
  act(() => tela.result.current.definirQuantidade(CAIXA, 4));
  await waitFor(() => expect(tela.result.current.noAparelho).toBe(false));
  tela.unmount();
  tela = montar();
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  expect(tela.result.current.rascunho?.itens[0].quantidade).toBe(4);
});

test('sem lugar no aparelho, vale o da memória; formato estragado ou de outra versão é ignorado', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
  const { fazer, atual, estado } = await abrir();
  await fazer((r) => r.definirQuantidade(CAIXA, 1));
  await fazer((r) => r.definirQuantidade(CAIXA, 2));
  expect(atual()!.itens[0].quantidade).toBe(2);
  expect(estado().noAparelho).toBe(false);
  vi.restoreAllMocks();
  await fazer((r) => r.definirQuantidade(CAIXA, 3));
  expect(estado().noAparelho).toBe(true);
  const { valor } = salvo();
  for (const ruim of [null, {}, [], { ...valor, itens: [] }, { ...valor, itens: [null] }, { ...valor, itens: [{ ...CAIXA, quantidade: 0 }] }, { ...valor, tentado: 1 }, { ...valor, id: 1 },
    { ...valor, digitados: null, itens: [] }, { ...valor, digitados: 'x' }, { ...valor, digitados: [null] }, { ...valor, digitados: [{ ...GILO, chave: 'c', quantidade: 0 }] }, { ...valor, digitados: [GILO] }]) {
    cleanup();
    localStorage.setItem('rascunho', JSON.stringify({ usuarioId: 'a', em: Date.now(), valor: ruim }));
    expect((await abrir()).atual()).toBeNull();
  }
});

test('repetir troca só o rascunho que a pessoa viu, com id novo; o que outra aba montou agora fica', async () => {
  const { fazer, atual } = await abrir();
  const ultimo = { enderecoId: 'e1', itens: [{ ...KG, quantidade: 2.5 }] };
  expect(await fazer((r) => r.repetir(ultimo, null))).toBe(true);
  const primeiro = atual()!;
  expect(salvo().valor).toEqual({ ...ultimo, id: expect.stringMatching(/^[0-9a-f-]{36}$/), dataEntrega: null, observacao: '', digitados: [], tentado: false, mudou: false });
  await fazer((r) => r.definirEntrega({ observacao: 'x', dataEntrega: '2026-12-28' }));
  await fazer((r) => r.marcarTentativa());

  // A outra aba montou outro, e o aviso dela ainda não chegou aqui.
  const guardado = salvo();
  localStorage.setItem('rascunho', JSON.stringify({ ...guardado, valor: { ...guardado.valor, id: 'da-outra' } }));
  for (const visto of [null, primeiro.id]) {
    expect(await fazer((r) => r.repetir(ultimo, visto))).toBe(false);
    expect([atual()!.id, salvo().valor.id]).toEqual(['da-outra', 'da-outra']);
  }
  expect(await fazer((r) => r.repetir(ultimo, 'da-outra'))).toBe(true);
  expect(atual()).toMatchObject({ ...ultimo, dataEntrega: null, observacao: '', tentado: false });
  expect([primeiro.id, 'da-outra']).not.toContain(atual()!.id);
});

test('escrito à mão: entra, muda, sai, continua ao fechar, e o rascunho só some sem nenhum item dos dois grupos', async () => {
  const { fazer, atual } = await abrir();
  await fazer((r) => r.escrever(GILO));
  await fazer((r) => r.escrever(GILO));
  const [um, dois] = atual()!.digitados;
  expect([um, dois]).toEqual([{ ...GILO, chave: expect.any(String) }, { ...GILO, chave: expect.any(String) }]);
  expect(um.chave).not.toBe(dois.chave);
  await fazer((r) => r.mudarEscrito(dois.chave, 5));
  await fazer((r) => r.definirQuantidade(CAIXA, 1));
  await fazer((r) => r.definirQuantidade(CAIXA, null));
  expect(atual()).toMatchObject({ itens: [], digitados: [{ quantidade: 2 }, { quantidade: 5 }] });
  cleanup();
  expect((await abrir('b')).atual()).toBeNull();
  cleanup();
  const denovo = await abrir();
  expect(denovo.atual()!.digitados).toEqual([um, { ...dois, quantidade: 5 }]);
  await denovo.fazer((r) => r.definirQuantidade(CAIXA, 1));
  await denovo.fazer((r) => r.mudarEscrito(um.chave, null));
  await denovo.fazer((r) => r.mudarEscrito(dois.chave, null));
  expect(denovo.atual()).toMatchObject({ itens: [{ quantidade: 1 }], digitados: [] });
  await denovo.fazer((r) => r.definirQuantidade(CAIXA, null));
  expect([denovo.atual(), salvo()]).toEqual([null, null]);
  await denovo.fazer((r) => r.mudarEscrito(um.chave, 3));
  expect([denovo.atual(), salvo()]).toEqual([null, null]);
});

test('escrito à mão mudado depois de tentar marca `mudou`, e durante o envio é percebido; unidade indisponível não gravou nada', async () => {
  const { fazer, atual } = await abrir();
  await fazer((r) => r.escrever(GILO));
  const [{ chave }] = atual()!.digitados;
  const enviado = (await fazer((r) => r.marcarTentativa()))!;
  await fazer((r) => r.mudarEscrito(chave, 3));
  expect(atual()).toMatchObject({ tentado: true, mudou: true });
  await fazer((r) => r.recusar(enviado.id, 'UNIDADE_INDISPONIVEL'));
  expect(atual()).toMatchObject({ id: enviado.id, tentado: false, mudou: false });
  expect(await fazer((r) => r.concluir(enviado))).toBe(true);
  expect(salvo()).toBeNull();
});

test('rascunho da versão anterior do app, sem `digitados`, continua valendo e aceita um escrito à mão', async () => {
  const antigo = { id: 'r1', dataEntrega: null, enderecoId: 'e1', observacao: 'x', itens: [{ ...CAIXA, quantidade: 3 }], tentado: true, mudou: false };
  localStorage.setItem('rascunho', JSON.stringify({ usuarioId: 'a', em: Date.now(), valor: antigo }));
  const { fazer, atual } = await abrir();
  expect(atual()).toEqual({ ...antigo, digitados: [] });
  // Só abrir e reenviar não conta como mudança.
  const enviado = (await fazer((r) => r.marcarTentativa()))!;
  expect(enviado).toMatchObject({ id: 'r1', mudou: false });
  await fazer((r) => r.escrever(GILO));
  expect(salvo().valor).toMatchObject({ id: 'r1', itens: antigo.itens, digitados: [GILO], mudou: true });
});

test('cada chave é um pedido, e a lista dos abertos segue a outra aba e conta o que não coube no aparelho', async () => {
  const { result } = renderHook(() => ({ um: useRascunho('a', 'rascunho:c1'), dois: useRascunho('a', 'rascunho:c2'), abertos: useRascunhosAbertos('a') }), { wrapper: QueryProvider });
  expect(result.current.abertos).toEqual([]);
  act(() => result.current.um.definirQuantidade(CAIXA, 1));
  await waitFor(() => expect(result.current.um.rascunho?.itens).toHaveLength(1));
  expect(result.current.dois.rascunho).toBeNull();
  localStorage.setItem('rascunho:c3', localStorage.getItem('rascunho:c1')!);
  localStorage.setItem('rascunho:c4', JSON.stringify({ ...JSON.parse(localStorage.getItem('rascunho:c1')!), usuarioId: 'b' }));
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'rascunho:c3' })));
  expect(result.current.abertos.sort()).toEqual(['rascunho:c1', 'rascunho:c3']);
  // O aviso de outra chave não mexe nesta.
  expect(result.current.dois.rascunho).toBeNull();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
  act(() => result.current.dois.definirQuantidade(CAIXA, 1));
  await waitFor(() => expect(result.current.abertos).toContain('rascunho:c2'));
});

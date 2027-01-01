// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { apagarDeOutros, apagarTudo, comecarSaida, desistirDaSaida, ler, salvar, terminarSaida } from './aparelho';

const DIA = 24 * 60 * 60 * 1000;
const ehTexto = (valor: unknown): valor is string => typeof valor === 'string';
const lerDe = (id: string) => ler('catalogo', id, ehTexto);
const gravar = (valor: unknown) => localStorage.setItem('catalogo', JSON.stringify(valor));

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

test('só devolve para a mesma pessoa, por 30 dias', () => {
  salvar('catalogo', 'a', 'x');
  expect(JSON.parse(localStorage.getItem('catalogo')!)).toEqual({ usuarioId: 'a', em: expect.any(Number), valor: 'x' });
  expect(lerDe('a')).toEqual({ valor: 'x', em: expect.any(Number) });
  expect(lerDe('b')).toBeNull();
  gravar({ usuarioId: 'a', em: Date.now() - 29 * DIA, valor: 'x' });
  expect(lerDe('a')?.valor).toBe('x');
  gravar({ usuarioId: 'a', em: Date.now() - 31 * DIA, valor: 'x' });
  expect(lerDe('a')).toBeNull();
});

test('ignora o que não tem o formato certo, e data à frente vira agora', () => {
  localStorage.setItem('catalogo', '{estragado');
  expect(lerDe('a')).toBeNull();
  const em = Date.now();
  for (const valor of [null, 5, [], {}, { usuarioId: 'a', valor: 'x' }, { usuarioId: 'a', em, valor: 5 }, { usuarioId: 'a', em: em + 40 * DIA, valor: 'x' }, { em, valor: 'x' }]) {
    gravar(valor);
    expect([valor, lerDe('a')]).toEqual([valor, null]);
  }
  gravar({ usuarioId: 'a', em: em + DIA, valor: 'x' });
  expect(lerDe('a')!.em).toBeLessThanOrEqual(Date.now());
});

test('apaga o de outra pessoa e o estragado, mantém o da mesma, e "tudo" apaga também o dela', () => {
  salvar('catalogo', 'a', 'x');
  localStorage.setItem('quem-entrou', 'y');
  apagarDeOutros('a');
  expect(lerDe('a')?.valor).toBe('x');
  apagarDeOutros('b');
  expect(localStorage.getItem('catalogo')).toBeNull();
  localStorage.setItem('catalogo', '{estragado');
  apagarDeOutros('a');
  expect(localStorage.getItem('catalogo')).toBeNull();
  salvar('catalogo', 'a', 'x');
  apagarTudo();
  expect({ ...localStorage }).toEqual({ 'quem-entrou': 'y' });
});

test.each(['coleta', 'fornecedores-do-dia'] as const)('%s segue o catálogo: some no toque em sair e quando outra pessoa entra', (chave) => {
  for (const apagar of [comecarSaida, () => apagarDeOutros('b'), apagarTudo]) {
    salvar(chave, 'a', 'x');
    apagarDeOutros('a');
    expect(ler(chave, 'a', ehTexto)?.valor).toBe('x');
    apagar();
    expect(localStorage.length).toBe(0);
  }
});

test.each(['opcoes-da-coleta', 'entregas'] as const)('%s espera a saída, como o rascunho: fica se ela não valeu, e nunca aparece para outra pessoa', (chave) => {
  const lerOpcoes = (id: string) => ler(chave, id, ehTexto)?.valor;
  const tocar = () => {
    salvar(chave, 'a', 'x');
    comecarSaida();
  };
  // O app fechou no meio da saída: ainda servem para a mesma pessoa, e só para ela.
  tocar();
  expect(JSON.parse(localStorage.getItem(chave)!)).toEqual({ usuarioId: 'a', em: expect.any(Number), saindo: true, valor: 'x' });
  expect([lerOpcoes('a'), lerOpcoes('b')]).toEqual(['x', undefined]);
  // Não valeu: a marca sai, e elas continuam.
  desistirDaSaida();
  expect(JSON.parse(localStorage.getItem(chave)!)).toEqual({ usuarioId: 'a', em: expect.any(Number), valor: 'x' });
  for (const apagar of [terminarSaida, apagarTudo, () => apagarDeOutros('b')]) {
    tocar();
    apagar();
    expect(localStorage.length).toBe(0);
  }
});

test('a sessão acaba sem "Sair": as cópias da equipe somem; o catálogo e os rascunhos esperam a mesma pessoa', () => {
  const DA_EQUIPE = ['coleta', 'fornecedores-do-dia', 'opcoes-da-coleta', 'entregas'] as const;
  const FICAM = ['catalogo', 'rascunho', 'rascunho:c1'] as const;
  for (const chave of [...DA_EQUIPE, ...FICAM]) salvar(chave, 'a', 'x');
  terminarSaida();
  expect(Object.keys(localStorage).sort()).toEqual([...FICAM].sort());
  for (const chave of FICAM) expect(ler(chave, 'a', ehTexto)?.valor).toBe('x');
});

test('sair: no toque o catálogo some e o rascunho fica marcado; a resposta decide', () => {
  const rascunho = () => JSON.parse(localStorage.getItem('rascunho') ?? 'null');
  const tocar = () => {
    salvar('catalogo', 'a', 'x');
    salvar('rascunho', 'a', 'r');
    comecarSaida();
  };
  comecarSaida();
  expect(localStorage.length).toBe(0);
  tocar();
  expect(localStorage.getItem('catalogo')).toBeNull();
  expect(rascunho()).toEqual({ usuarioId: 'a', em: expect.any(Number), saindo: true, valor: 'r' });
  // Mudar o rascunho não tira a marca, e ele continua servindo para a mesma pessoa.
  salvar('rascunho', 'a', 'r2');
  expect(rascunho()).toMatchObject({ saindo: true, valor: 'r2' });
  expect(ler('rascunho', 'a', ehTexto)?.valor).toBe('r2');
  expect(ler('rascunho', 'b', ehTexto)).toBeNull();
  // A pessoa continua dentro. Depois, a sessão acaba sozinha: nada some.
  desistirDaSaida();
  expect(rascunho()).toEqual({ usuarioId: 'a', em: expect.any(Number), valor: 'r2' });
  terminarSaida();
  expect(rascunho()).not.toBeNull();
  // Não há sessão: a saída tinha valido.
  tocar();
  terminarSaida();
  expect(rascunho()).toBeNull();
  // Outra pessoa entra, com ou sem a marca.
  for (const marcar of [false, true]) {
    salvar('rascunho', 'a', 'r');
    if (marcar) comecarSaida();
    apagarDeOutros('b');
    expect(rascunho()).toBeNull();
  }
  // A marca de uma pessoa não passa para o rascunho de outra.
  tocar();
  salvar('rascunho', 'b', 'z');
  expect(rascunho().saindo).toBeUndefined();
});

test('os rascunhos da equipe, um por cliente, seguem o mesmo caminho: marca, volta atrás, saída e troca de pessoa', () => {
  const CHAVES = ['rascunho', 'rascunho:c1', 'rascunho:c2'] as const;
  const guardar = () => CHAVES.forEach((chave) => salvar(chave, 'a', 'r'));
  const marcas = () => CHAVES.map((chave) => JSON.parse(localStorage.getItem(chave) ?? 'null')?.saindo ?? null);
  localStorage.setItem('rascunhos-de-outro-programa', 'x');
  guardar();
  comecarSaida();
  expect(marcas()).toEqual([true, true, true]);
  desistirDaSaida();
  expect(marcas()).toEqual([null, null, null]);
  terminarSaida();
  apagarDeOutros('a');
  expect(localStorage.length).toBe(4);
  for (const apagar of [() => (comecarSaida(), terminarSaida()), () => apagarDeOutros('b'), apagarTudo]) {
    guardar();
    apagar();
    expect({ ...localStorage }).toEqual({ 'rascunhos-de-outro-programa': 'x' });
  }
  // Um estragado não impede os outros.
  guardar();
  localStorage.setItem('rascunho', '{estragado');
  comecarSaida();
  terminarSaida();
  expect(CHAVES.map((chave) => localStorage.getItem(chave))).toEqual(['{estragado', null, null]);
});

test('armazenamento cheio ou bloqueado não dá erro', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('cheio', 'QuotaExceededError');
  });
  salvar('catalogo', 'a', 'x');
  expect(lerDe('a')).toBeNull();
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('bloqueado', 'SecurityError');
  });
  salvar('catalogo', 'a', 'x');
  apagarDeOutros('a');
  for (const fn of [comecarSaida, desistirDaSaida, terminarSaida, apagarTudo]) fn();
  expect(salvar('rascunho', 'a', 'x')).toBe(false);
  expect(lerDe('a')).toBeNull();
});

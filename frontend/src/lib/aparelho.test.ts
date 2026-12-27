// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { apagarDeOutros, apagarTudo, ler, salvar } from './aparelho';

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
  apagarTudo();
  expect(lerDe('a')).toBeNull();
});

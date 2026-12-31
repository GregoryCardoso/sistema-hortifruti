// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { esquecer, guardar, lerGuardado } from './quemEntrou';

const ANA = { id: '1', nome: 'Ana', papel: 'funcionario' as const };
const DIA = 24 * 60 * 60 * 1000;
const gravar = (valor: unknown) => localStorage.setItem('quem-entrou', JSON.stringify(valor));

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

test('guarda só id, nome e papel, por 30 dias', () => {
  guardar({ ...ANA, telefone: '10900000001' } as typeof ANA);
  expect(JSON.parse(localStorage.getItem('quem-entrou')!)).toEqual({ usuario: ANA, em: expect.any(Number) });
  expect(lerGuardado()).toEqual(ANA);
  guardar({ ...ANA, papel: 'fornecedor' } as never);
  expect(lerGuardado()).toEqual({ ...ANA, papel: 'fornecedor' });
  gravar({ usuario: ANA, em: Date.now() - 29 * DIA });
  expect(lerGuardado()).toEqual(ANA);
  gravar({ usuario: ANA, em: Date.now() - 31 * DIA });
  expect(lerGuardado()).toBeNull();
  guardar(ANA);
  esquecer();
  expect(localStorage.length).toBe(0);
});

test('guardar mantém o catálogo e o rascunho da mesma pessoa, sem a marca de saída, e apaga os de outra', () => {
  const guardado = { usuarioId: ANA.id, em: Date.now(), valor: [] };
  const catalogo = JSON.stringify(guardado);
  localStorage.setItem('catalogo', catalogo);
  localStorage.setItem('rascunho', JSON.stringify({ ...guardado, saindo: true }));
  guardar(ANA);
  esquecer();
  expect(localStorage.getItem('catalogo')).toBe(catalogo);
  expect(JSON.parse(localStorage.getItem('rascunho')!)).toEqual(guardado);
  guardar({ ...ANA, id: '2' });
  expect(Object.keys(localStorage)).toEqual(['quem-entrou']);
});

test('ignora o que não tem o formato certo', () => {
  localStorage.setItem('quem-entrou', '{estragado');
  expect(lerGuardado()).toBeNull();
  const em = Date.now();
  for (const valor of [
    null, 5, 'x', [], {}, { em }, { usuario: null, em }, { usuario: ANA }, { usuario: ANA, em: '1' }, { usuario: ANA, em: em + 400 * DIA },
    { usuario: { ...ANA, papel: 'dono' }, em }, { usuario: { ...ANA, nome: 5 }, em }, { usuario: { ...ANA, id: undefined }, em },
  ]) {
    gravar(valor);
    expect([valor, lerGuardado()]).toEqual([valor, null]);
  }
});

test('armazenamento bloqueado pelo navegador não dá erro', () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('bloqueado', 'SecurityError');
  });
  guardar(ANA);
  esquecer();
  expect(lerGuardado()).toBeNull();
});

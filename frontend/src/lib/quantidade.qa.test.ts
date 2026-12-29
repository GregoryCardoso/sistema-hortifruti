// Fatia 1.3b, critérios 17 e 22a: a conta da tela é a do banco, refeita aqui só com inteiros, e o que se digita vira a quantidade certa.
import { expect, test } from 'vitest';
import { lerQuantidade, mostrarQuantidade, somarQuantidade, subtotal } from './quantidade';

let semente = 20261227;
const sortear = (n: number) => (semente = (semente * 48271) % 2147483647) % n;

test('100 mil subtotais, com meio centavo no meio, iguais à conta com inteiros', () => {
  let meios = 0;
  const errados: number[][] = [];
  for (let i = 0; i < 100_000; i += 1) {
    const milesimos = 1 + sortear(i % 2 ? 99_999_999 : 5_000);
    const centavos = sortear(i % 3 ? 1_000 : 5_000_000);
    if ((milesimos * centavos) % 1000 === 500) meios += 1;
    const certo = Number((BigInt(milesimos) * BigInt(centavos) + 500n) / 1000n);
    if (subtotal(milesimos / 1000, centavos) !== certo) errados.push([milesimos, centavos]);
  }
  expect(errados).toEqual([]);
  expect(meios).toBeGreaterThan(100);
});

test('todo milésimo até 20 kg, com vírgula ou ponto, é lido e mostrado sem mudar; + e − voltam ao mesmo valor', () => {
  const errados: number[] = [];
  for (let m = 1; m <= 20_000; m += 1) {
    const valor = m / 1000;
    const texto = mostrarQuantidade(valor);
    const certo = lerQuantidade(texto, true) === valor && lerQuantidade(valor.toFixed(3), true) === valor && lerQuantidade(texto, false) === (m % 1000 ? null : valor);
    if (!certo || somarQuantidade(somarQuantidade(valor, 1)!, -1) !== valor) errados.push(m);
  }
  expect(errados).toEqual([]);
});

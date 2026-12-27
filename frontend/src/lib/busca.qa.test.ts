// Fatia 1.2a, critério 12: telefone digitado aos poucos, com e sem pontuação e com +55, nunca some da lista.
import { expect, test } from 'vitest';
import { combinaTelefone } from './busca';
import { formatarTelefone } from './telefone';

// Celular, fixo, e DDD 55, que também é o código do país.
const TELEFONES = ['10912345678', '1032345678', '55912345678', '5532345678'];
const achou = (busca: string, telefone: string) => [busca, telefone, combinaTelefone(busca, telefone)];

test('cada tecla do número, puro ou com pontuação, continua achando', () => {
  for (const telefone of TELEFONES) {
    for (const escrito of [telefone, formatarTelefone(telefone)]) {
      for (let n = 1; n <= escrito.length; n += 1) {
        const busca = escrito.slice(0, n);
        // "(" sozinho ainda não é um telefone.
        if (/\d/.test(busca)) expect(achou(busca, telefone)).toEqual([busca, telefone, true]);
      }
    }
  }
});

test('com +55 na frente, cada tecla depois do código do país continua achando', () => {
  for (const telefone of TELEFONES) {
    for (const escrito of [`+55${telefone}`, `+55 ${formatarTelefone(telefone)}`, `+ 55 ${telefone}`]) {
      const inicio = escrito.indexOf('55') + 2;
      for (let n = inicio + 1; n <= escrito.length; n += 1) {
        const busca = escrito.slice(0, n);
        if (/\d/.test(busca.slice(inicio))) expect(achou(busca, telefone)).toEqual([busca, telefone, true]);
      }
    }
  }
});

test('número de outro cliente, texto ou só o código do país não acham', () => {
  for (const busca of ['+55', '+', '+55 (', '10 91234-5679', '+55 11', 'tel 1091', '1091234567890']) {
    expect(achou(busca, '10912345678')).toEqual([busca, '10912345678', false]);
  }
});

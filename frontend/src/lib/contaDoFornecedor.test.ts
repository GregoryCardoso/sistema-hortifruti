import { expect, test } from 'vitest';
import { ApiRequestError } from '@/services/api';
import { contaEmTexto, podeTerGravado, textoSemPreco, valorEmMetodo } from './contaDoFornecedor';

const texto = (faltaPagarCentavos: number, semPreco = 0) => contaEmTexto({ faltaPagarCentavos, semPreco }).replaceAll('\u00a0', ' ');

test('falta, adiantado sem sinal de menos e nada a pagar; com lançamento sem preço, só até agora', () => {
  expect([texto(40000), texto(-5000), texto(0)]).toEqual(['Falta pagar R$ 400,00', 'Adiantado R$ 50,00', 'Nada a pagar']);
  expect([texto(9000, 2), texto(-50000, 3), texto(0, 1)]).toEqual(['Falta pagar, até agora, R$ 90,00', 'Adiantado, até agora, R$ 500,00', 'Nada a pagar, até agora']);
  expect([1, 2].map(textoSemPreco)).toEqual(['1 lançamento sem preço', '2 lançamentos sem preço']);
});

test('a forma dentro da frase', () => {
  const frases = (['pix', 'dinheiro', 'cartao', 'cheque'] as const).map((metodo) => valorEmMetodo({ valorCentavos: 100, metodo }).replace('\u00a0', ' '));
  expect(frases).toEqual(['R$ 1,00 em Pix', 'R$ 1,00 em dinheiro', 'R$ 1,00 em cartão', 'R$ 1,00 em cheque']);
});

test('só a recusa da API prova que nada foi gravado', () => {
  const erro = (status: number | undefined, code: string) => new ApiRequestError({ status, code, message: 'x' });
  for (const duvida of [erro(undefined, 'SEM_CONEXAO'), erro(500, 'ERRO_INTERNO'), erro(504, 'ERRO')]) expect([duvida.code, podeTerGravado(duvida)]).toEqual([duvida.code, true]);
  for (const certeza of [erro(400, 'VALOR_INVALIDO'), erro(409, 'ID_JA_USADO')]) expect([certeza.code, podeTerGravado(certeza)]).toEqual([certeza.code, false]);
});

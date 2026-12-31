// RN57: só a unidade marcada (Kg) aceita quantidade quebrada. A API confere de novo.
const FORMATO = /^(\d{1,5}([.,]\d{0,3})?|[.,]\d{1,3})$/;
export const MAXIMO = 99_999.999;

const arredondar = (valor: number) => Math.round(valor * 1000) / 1000;

// "2,5" e "2.5" viram 2.5. Devolve `null` se não serve para a unidade. Zero só serve onde é uma resposta, como na contagem do estoque.
export function lerQuantidade(texto: string, aceitaFracao: boolean, aceitaZero = false): number | null {
  const limpo = texto.trim();
  if (!FORMATO.test(limpo)) return null;
  const valor = Number(limpo.replace(',', '.'));
  return (valor > 0 || aceitaZero) && (aceitaFracao || Number.isInteger(valor)) ? valor : null;
}

// Vazio só é erro quando o produto já está no pedido, com o `valor`.
export const quantidadeErrada = (texto: string, aceitaFracao: boolean, valor?: number, aceitaZero = false): boolean =>
  lerQuantidade(texto, aceitaFracao, aceitaZero) === null && !(texto.trim() === '' && valor === undefined);

export const mostrarQuantidade = (valor: number): string => String(valor).replace('.', ',');

export const erroDaQuantidade = (aceitaFracao: boolean, aceitaZero = false): string =>
  aceitaFracao ? `Use um número${aceitaZero ? '' : ' maior que zero'}, com até 3 casas, como 2,5.` : 'Use um número inteiro, como 2.';

// De 1 em 1. `null` tira o item: chegaria a zero ou menos.
export function somarQuantidade(atual: number, passo: 1 | -1): number | null {
  const novo = arredondar(atual + passo);
  if (novo > MAXIMO) return atual;
  return novo > 0 ? novo : null;
}

// Junta duas linhas do mesmo produto em uma, sem passar do máximo que a API aceita.
export const juntarQuantidades = (uma: number, outra: number, aceitaFracao: boolean): number =>
  Math.min(arredondar(uma + outra), aceitaFracao ? MAXIMO : Math.floor(MAXIMO));

// Em centavos, igual ao `round(qtd * preco, 2)` do banco. Milésimos inteiros: 1,005 × 1,00 dá 1,01.
export const subtotal = (quantidade: number, precoCentavos: number): number => Math.round((Math.round(quantidade * 1000) * precoCentavos) / 1000);

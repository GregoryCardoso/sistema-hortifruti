const REAIS = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const INTEIRO = new Intl.NumberFormat('pt-BR');

// 7500 vira "R$ 75,00".
export const reais = (centavos: number): string => REAIS.format(centavos / 100);

// "75", "75,5", "75.50" e "1.234,50". "1.500" não serve: pode ser 1,50 ou 1.500,00.
const FORMATO = /^(?:(\d{1,9})(?:[.,](\d{1,2}))?|(\d{1,3}(?:\.\d{3})+),(\d{1,2}))$/;
export const PRECO_MAXIMO = 9_999_999;

// Os do campo, para a tela guardar o lugar deles.
export const ERROS_DO_PRECO = { vazio: 'Digite o preço.', formato: 'Use só números e vírgula, como 75,50.', maximo: 'Use um valor até R$ 99.999,99.' };
type Lido = { centavos: number } | { erro: string };

// Do texto direto para centavos, sem passar por número quebrado. A API confere de novo.
// Outro `maximo` tem as próprias mensagens.
export function lerPreco(texto: string, maximo = PRECO_MAXIMO, erros = ERROS_DO_PRECO): Lido {
  const limpo = texto.trim();
  if (limpo === '') return { erro: erros.vazio };
  const partes = FORMATO.exec(limpo);
  if (!partes) return { erro: erros.formato };
  const [, simples, casasSimples, comMilhar, casasComMilhar] = partes;
  const casas = (casasSimples ?? casasComMilhar ?? '').padEnd(2, '0');
  const centavos = Number((simples ?? comMilhar).replaceAll('.', '') + casas);
  return centavos > maximo ? { erro: erros.maximo } : { centavos };
}

// Um pagamento ou lançamento, de R$ 0,01 a R$ 999.999,99.
export const VALOR_MAXIMO = 99_999_999;
const FORA_DO_LIMITE = 'Use um valor de R$ 0,01 a R$ 999.999,99.';
export const ERROS_DO_VALOR = { ...ERROS_DO_PRECO, vazio: 'Digite o valor.', maximo: FORA_DO_LIMITE };
export function lerValor(texto: string): Lido {
  const lido = lerPreco(texto, VALOR_MAXIMO, ERROS_DO_VALOR);
  return 'centavos' in lido && lido.centavos === 0 ? { erro: FORA_DO_LIMITE } : lido;
}

// Para o campo: 7550 vira "75,50".
export const mostrarPreco = (centavos: number): string => `${INTEIRO.format(Math.floor(centavos / 100))},${String(centavos % 100).padStart(2, '0')}`;

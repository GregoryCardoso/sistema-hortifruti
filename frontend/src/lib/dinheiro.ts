const REAIS = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

// 7500 vira "R$ 75,00".
export const reais = (centavos: number): string => REAIS.format(centavos / 100);

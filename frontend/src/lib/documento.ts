// Dígito do CPF e do CNPJ. O peso cresce da direita para a esquerda, de 2 até `maior`, e recomeça.
// Cada caractere vale o código ASCII menos 48: o número vale ele mesmo, e "A", 17.
function digito(base: string, maior: number): string {
  const soma = [...base].reverse().reduce((total, letra, i) => total + (letra.charCodeAt(0) - 48) * (2 + (i % (maior - 1))), 0);
  const resto = soma % 11;
  return String(resto < 2 ? 0 : 11 - resto);
}

function confere(texto: string, maior: number): boolean {
  const base = texto.slice(0, -2);
  const primeiro = digito(base, maior);
  return texto === base + primeiro + digito(base + primeiro, maior);
}

// RN49: só para avisar na tela, nunca para impedir. Aceita com ou sem pontuação e o CNPJ com letras. Vazio não é erro.
export function documentoPareceErrado(digitado: string): boolean {
  if (!digitado.trim()) return false;
  const texto = digitado.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
  if (/^(\d)\1*$/.test(texto)) return true;
  if (/^\d{11}$/.test(texto)) return !confere(texto, 11);
  if (/^[A-Z\d]{12}\d{2}$/.test(texto)) return !confere(texto, 9);
  return true;
}

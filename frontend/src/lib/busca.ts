export function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Todas as palavras da busca precisam aparecer em algum dos textos, em qualquer ordem.
export function combina(busca: string, ...textos: (string | null)[]): boolean {
  const onde = semAcento(textos.filter(Boolean).join(' '));
  return semAcento(busca).split(/\s+/).every((palavra) => onde.includes(palavra));
}

// Telefone digitado ou colado de qualquer jeito, inclusive com +55. `telefone` só tem dígitos.
export function combinaTelefone(busca: string, telefone: string): boolean {
  // Sem o "+", 55 só é o país com o número completo: também é um DDD.
  const digitos = busca.replace(/^\s*\+\s*55/, '').replace(/[\s().+-]/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return /^\d+$/.test(digitos) && telefone.includes(digitos);
}

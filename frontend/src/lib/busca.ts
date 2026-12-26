export function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Todas as palavras da busca precisam aparecer em algum dos textos, em qualquer ordem.
export function combina(busca: string, ...textos: (string | null)[]): boolean {
  const onde = semAcento(textos.filter(Boolean).join(' '));
  return semAcento(busca).split(/\s+/).every((palavra) => onde.includes(palavra));
}

// Abre a página do zero, com a memória vazia, no lugar da atual no histórico.
export function abrirDoZero(destino: string): void {
  window.location.replace(destino);
}

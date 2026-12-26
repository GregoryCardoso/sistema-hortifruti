// Só para mostrar. Quem normaliza o que foi digitado é a API.
export function formatarTelefone(digitos: string): string {
  return digitos.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
}

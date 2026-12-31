import { useQuery } from '@tanstack/react-query';
import { FINANCEIRO } from '@/lib/catalogo';
import { exportarMes } from '@/services/api';
import type { ArquivoDoMes } from '@/types/api';

// Fechada a tela, os arquivos saem da memória. Aberta de novo, são preparados outra vez.
export const useExportacao = (mes: string) => useQuery({ queryKey: [...FINANCEIRO, 'exportar', mes], queryFn: ({ signal }) => exportarMes(mes, signal), gcTime: 0 });

const TIPO = 'text/csv;charset=utf-8';
export const comoArquivo = ({ nome, conteudo }: ArquivoDoMes): File => new File([conteudo], nome, { type: TIPO });

// O navegador lê o arquivo depois do toque: solto na hora, o Safari não baixaria nada.
const SOLTAR_MS = 60_000;
export function baixar(arquivo: File): void {
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement('a');
  link.href = url;
  link.download = arquivo.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), SOLTAR_MS);
}

// Só em `https`, e só no aparelho que aceita estes arquivos.
export const podeEnviar = (files: File[]): boolean => typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files });

// Fechar sem escolher para quem mandar não é erro.
export const desistiu = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError';

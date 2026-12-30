import { useDemora } from '@/components/Consulta';
import { useFila } from '@/lib/fila';

// Quanto falta enviar. Só depois de um segundo, para não piscar com internet boa. Sem `pessoaId`, a fila nem é aberta.
export function useFaltaEnviar(pessoaId: string | null) {
  const fila = useFila(pessoaId) ?? [];
  const aguardando = fila.filter(({ situacao }) => situacao === 'aguardando').length;
  const recusados = fila.filter(({ situacao }) => situacao === 'recusado').length;
  if (!useDemora(aguardando + recusados > 0)) return null;
  const textos = [aguardando > 0 && `${aguardando} aguardando envio`, recusados > 0 && (recusados === 1 ? '1 não foi aceito' : `${recusados} não foram aceitos`)];
  return { texto: textos.filter(Boolean).join(', '), haRecusado: recusados > 0 };
}

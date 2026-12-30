import { useState } from 'react';
import { lerPreco, mostrarPreco } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';

// O que foi digitado em uma lista de preços: serve a Preços do dia e a Preços da compra.
// `visto` é o preço que estava na tela quando a pessoa começou a digitar. `mudou`: outra pessoa o trocou, e esta já foi avisada.
export type Digitado = { texto: string; visto: number | null; mudou?: boolean };
export type Digitados = Record<string, Digitado>;
const NADA: Digitados = {};
const NENHUM: ReadonlySet<string> = new Set();

// O que está no campo e o que ele vale. Vazio só é erro onde já havia preço: preço não é apagado, só trocado.
export function lerDigitado(precoCentavos: number | null, digitado: Digitado | undefined) {
  const texto = digitado?.texto ?? (precoCentavos === null ? '' : mostrarPreco(precoCentavos));
  const intocada = texto.trim() === '' && precoCentavos === null;
  const lido = lerPreco(texto);
  const visto = digitado ? digitado.visto : precoCentavos;
  return {
    digitado, texto, visto,
    centavos: 'centavos' in lido ? lido.centavos : null,
    erro: !intocada && 'erro' in lido ? lido.erro : undefined,
    mudou: digitado !== undefined && (digitado.mudou || visto !== precoCentavos),
  };
}
type Lida = Pick<ReturnType<typeof lerDigitado>, 'digitado' | 'centavos' | 'erro'>;

// `memoria` é o nome de onde o digitado continua ao trocar de tela.
export function usePrecosDigitados(memoria: string) {
  const [guardados, guardar] = useMemoria(memoria, NADA);
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso os campos têm o próprio valor.
  const [digitados, setDigitados] = useState(guardados);
  // Só reclama depois de sair do campo. O que ficou errado antes de trocar de tela já aparece errado.
  const [reclamados, setReclamados] = useState<ReadonlySet<string>>(() => new Set(Object.keys(guardados)));

  function mudar(como: (atuais: Digitados) => Digitados) {
    setDigitados(como);
    guardar(como);
  }
  const semEles = (ids: string[]) => (atuais: Digitados) => Object.fromEntries(Object.entries(atuais).filter(([id]) => !ids.includes(id)));
  const reclamar = (id: string, sim: boolean) => setReclamados((atuais) => new Set(sim ? [...atuais, id] : [...atuais].filter((outro) => outro !== id)));

  return {
    digitados,
    reclamados,
    reclamarDe: (ids: string[]) => setReclamados(new Set(ids)),
    digitar(id: string, texto: string, precoCentavos: number | null) {
      reclamar(id, false);
      mudar((atuais) => ({ ...atuais, [id]: { ...(atuais[id] ?? { visto: precoCentavos }), texto } }));
    },
    aoSair(id: string, { digitado, centavos, erro }: Lida) {
      if (!digitado) return;
      // O aviso pode empurrar o que vem abaixo. Se surgisse no meio do toque em outro campo, o toque se perderia.
      if (erro) return void setTimeout(() => reclamar(id, true));
      if (centavos === digitado.visto) mudar(semEles([id]));
      else if (centavos !== null) mudar((atuais) => ({ ...atuais, [id]: { ...digitado, texto: mostrarPreco(centavos) } }));
    },
    tirar: (ids: string[]) => mudar(semEles(ids)),
    // Some da tela. Na memória, só o que `esquecer` tirou.
    limpar() {
      setDigitados(NADA);
      setReclamados(NENHUM);
    },
    // Só o que foi enviado, com o mesmo valor: quem saiu e voltou antes da resposta pode ter digitado outro.
    esquecer: (enviados: Map<string, number>) =>
      guardar((atuais) =>
        Object.fromEntries(
          Object.entries(atuais).filter(([id, { texto }]) => {
            const lido = lerPreco(texto);
            return !('centavos' in lido && enviados.get(id) === lido.centavos);
          })
        )
      ),
    // Nada é trocado sozinho: o digitado continua, e a linha mostra o preço de agora. Salvar de novo grava o digitado.
    verDeNovo: (agora: Map<string, number | null>) =>
      mudar((atuais) => Object.fromEntries(Object.entries(atuais).map(([id, d]) => [id, trocou(agora, id, d.visto) ? { ...d, visto: agora.get(id) ?? null, mudou: true } : d]))),
  };
}

// Outra pessoa trocou o preço depois de `visto`.
export const trocou = (agora: Map<string, number | null>, id: string, visto: number | null) => agora.has(id) && agora.get(id) !== visto;

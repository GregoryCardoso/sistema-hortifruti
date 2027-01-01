import { keepPreviousData, queryOptions, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buscarAgora } from '@/lib/buscarAgora';
import { ESTOQUE, FINANCEIRO, LISTA } from '@/lib/catalogo';
import { lerPreco, mostrarPreco, reais } from '@/lib/dinheiro';
import { useFila, type Envio, type TipoDeEnvio } from '@/lib/fila';
import { useMemoria } from '@/lib/memoria';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
import { METODOS } from '@/lib/recebimentos';
import { useFilaSemSumir } from '@/lib/useFilaSemSumir';
import { ApiRequestError, venderNaPedra, verVendasDaPedra } from '@/services/api';
import type { CorpoDaVenda, Metodo, VendaNaPedra, VendasDoDia } from '@/types/api';

const PEDRA = ['pedra'];
export const MUDA_COM_VENDA = [PEDRA, ESTOQUE, FINANCEIRO];
// `data` vazia é hoje.
const consultaDasVendas = (data: string) => queryOptions({ queryKey: [...PEDRA, data], queryFn: ({ signal }) => verVendasDaPedra(data, signal), ...LISTA });
export const useVendasDoDia = (data: string) => useQuery({ ...consultaDasVendas(data), placeholderData: keepPreviousData });
// O dia aberto em Vendas do dia, com o nome dele na memória: continua ao ir anular e voltar.
export const DIA_DA_PEDRA = 'dia-da-pedra';

export const FORMAS = Object.keys(METODOS) as Metodo[];
export const CAMPO_DA_FORMA = { pix: 'pixCentavos', dinheiro: 'dinheiroCentavos', cartao: 'cartaoCentavos' } as const satisfies Record<Metodo, keyof CorpoDaVenda>;

export type Modo = 'total' | 'itens';
// `chave` só separa as linhas na tela: o mesmo produto pode aparecer duas vezes.
export type ItemDaVenda = { chave: string; nome: string; unidade: string; conteudo: string | null; quantidade: number; precoCentavos: number } & ({ produtoUnidadeId: string } | { unidadeId: string });
type Textos = Record<Metodo, string>;
export type Centavos = Record<Metodo, number>;
// Como está na tela: os valores são o texto digitado, e cada modo tem as próprias formas.
// `envio` fica até a venda ser guardada ou gravada: repetir com o mesmo `id` depois de uma resposta perdida não grava duas.
// `corpos` é o que já se tentou salvar com ele, em texto, e `desde`, a hora do primeiro toque com o último deles.
// `direto`: o aparelho não guardou. Daqui em diante só vai direto, que confere o que ficou gravado.
type EnvioDaVenda = { id: string; desde: number; corpos: string[]; direto: boolean };
export type VendaAberta = { modo: Modo; total: string; formas: Record<Modo, Textos>; itens: ItemDaVenda[]; envio: EnvioDaVenda | null };
const SEM_FORMAS: Textos = { pix: '', dinheiro: '', cartao: '' };
export const VENDA_VAZIA: VendaAberta = { modo: 'total', total: '', formas: { total: SEM_FORMAS, itens: SEM_FORMAS }, itens: [], envio: null };

const somar = (valores: number[]) => valores.reduce((soma, valor) => soma + valor, 0);
export const totalDosItens = (itens: ItemDaVenda[]): number => somar(itens.map(({ quantidade, precoCentavos }) => subtotal(quantidade, precoCentavos)));

function lerOpcional(texto: string): { centavos: number; erro?: string } {
  if (texto.trim() === '') return { centavos: 0 };
  const lido = lerPreco(texto);
  return 'erro' in lido ? { centavos: 0, erro: lido.erro } : lido;
}

// A conta do modo aberto. `total` é `null` enquanto não há: aí vale a soma das formas. Só para mostrar e preencher: quem confere é a API.
export function contaDaVenda({ modo, total: digitado, formas, itens }: VendaAberta) {
  const lidas = FORMAS.map((qual) => ({ qual, ...lerOpcional(formas[modo][qual]) }));
  const doTotal = lerOpcional(digitado);
  const centavos = Object.fromEntries(lidas.map((uma) => [uma.qual, uma.centavos])) as Centavos;
  const erros = Object.fromEntries(lidas.flatMap(({ qual, erro }) => (erro ? [[qual, erro]] : []))) as Partial<Textos>;
  const temTotal = modo === 'itens' ? itens.length > 0 : digitado.trim() !== '' && !doTotal.erro;
  const total = !temTotal ? null : modo === 'itens' ? totalDosItens(itens) : doTotal.centavos;
  const recebido = somar(Object.values(centavos));
  return { centavos, erros, erroDoTotal: modo === 'total' ? doTotal.erro : undefined, total, recebido, falta: total === null ? 0 : total - recebido };
}

// O toque no nome de uma forma: ela recebe o que falta ou, se o total inteiro está em outra, fica com ele. `null` quando nada muda.
export function tocarNaForma(total: number, centavos: Centavos, qual: Metodo): Centavos | null {
  const outras = FORMAS.filter((outra) => outra !== qual);
  const falta = total - somar(outras.map((outra) => centavos[outra]));
  if (falta > 0) return { ...centavos, [qual]: falta };
  const comTudo = falta === 0 ? outras.find((outra) => centavos[outra] === total) : undefined;
  return comTudo && total > 0 ? { ...centavos, [comTudo]: 0, [qual]: total } : null;
}

// Só o do modo aberto. O total digitado não vai: quem calcula é o servidor.
export function corpoDaVenda(venda: VendaAberta): CorpoDaVenda {
  const { centavos } = contaDaVenda(venda);
  const itens = venda.itens.map(({ quantidade, precoCentavos, ...item }) => ({
    quantidade, precoCentavos,
    ...('produtoUnidadeId' in item ? { produtoUnidadeId: item.produtoUnidadeId } : { nome: item.nome, unidadeId: item.unidadeId }),
  }));
  return { ...Object.fromEntries(FORMAS.flatMap((qual) => (centavos[qual] > 0 ? [[CAMPO_DA_FORMA[qual], centavos[qual]]] : []))), ...(venda.modo === 'itens' && { itens }) };
}

// O que ficou gravado é o que foi enviado agora? Se só isto foi tentado com o `id`, é. Se não, compara os valores, e não os nomes, que o admin
// pode ter mudado no cadastro. O nome só conta quando outra tentativa tinha os mesmos valores. O servidor devolve os itens em outra ordem.
type Valores = CorpoDaVenda | Pick<VendaNaPedra, (typeof CAMPO_DA_FORMA)[Metodo] | 'itens'>;
const emOrdem = (itens: unknown[][]) => itens.map((item) => JSON.stringify(item)).sort();
const valoresDe = (venda: Valores) =>
  JSON.stringify([FORMAS.map((qual) => venda[CAMPO_DA_FORMA[qual]] ?? 0), emOrdem((venda.itens ?? []).map(({ quantidade, precoCentavos }) => [quantidade, precoCentavos]))]);
const mesmosValores = (uma: Valores, outra: Valores) => valoresDe(uma) === valoresDe(outra);
export function mesmaVenda(gravada: VendaNaPedra, enviada: VendaAberta): boolean {
  const corpo = corpoDaVenda(enviada);
  const outras = (enviada.envio?.corpos ?? []).filter((outro) => outro !== JSON.stringify(corpo)).map((outro) => JSON.parse(outro) as CorpoDaVenda);
  if (outras.length === 0) return true;
  if (!mesmosValores(gravada, corpo)) return false;
  const nomes = (itens: Pick<ItemDaVenda, 'nome' | 'unidade' | 'conteudo' | 'quantidade' | 'precoCentavos'>[]) =>
    emOrdem(itens.map(({ nome, unidade, conteudo, quantidade, precoCentavos }) => [nome, unidade, conteudo, quantidade, precoCentavos])).join();
  return !outras.some((outra) => mesmosValores(outra, corpo)) || nomes(gravada.itens) === nomes(enviada.modo === 'itens' ? enviada.itens : []);
}

// No formato que a fila do aparelho usa. Repetir é seguro: a API devolve o que está gravado com aquele `id`.
export const enviarVenda = ({ id, pessoaId, corpo, haSegundos }: { id: string; pessoaId: string; corpo: CorpoDaVenda; haSegundos: number }) => venderNaPedra({ id, pessoaId, haSegundos, ...corpo });

// Para refazer à mão a que não foi aceita: "Venda na pedra de R$ 255,00: Pix R$ 155,00, Dinheiro R$ 100,00."
const ITENS_NO_TEXTO = 3;
export function textoDaVenda(venda: VendaAberta): string {
  const { centavos, recebido } = contaDaVenda(venda);
  const formas = FORMAS.filter((qual) => centavos[qual] > 0).map((qual) => `${METODOS[qual]} ${reais(centavos[qual])}`);
  const texto = `Venda na pedra de ${reais(recebido)}: ${formas.join(', ')}`;
  if (venda.modo !== 'itens') return texto;
  const ditos = venda.itens.slice(0, ITENS_NO_TEXTO).map(({ quantidade, unidade, nome, precoCentavos }) => `${mostrarQuantidade(quantidade)} ${unidade} de ${nome} a ${reais(precoCentavos)}`);
  const resto = venda.itens.length - ditos.length;
  return `${texto}. ${ditos.join(', ')}${resto > 0 ? ` e mais ${resto}` : ''}`;
}

// A venda na fila do aparelho.
export const TIPO_PEDRA = 'pedra';
export const envioDaPedra: TipoDeEnvio = {
  desfaz: false,
  aoTirar: 'Esta venda não foi gravada. Se ainda vale, salve de novo.',
  dica: ({ situacao }, papel) => {
    if (situacao === 'recusado') return null;
    return papel === 'admin' ? 'Se estiver errada, corrija em Vendas do dia depois que chegar.' : 'Se estiver errada, peça ao dono para corrigir depois que chegar.';
  },
  async enviar({ id, pessoaId, corpo, haSegundos }) {
    const enviado = corpo as CorpoDaVenda;
    const { venda, repetido } = await enviarVenda({ id, pessoaId, corpo: enviado, haSegundos });
    // Só acontece se o aparelho guardou depois do prazo e a pessoa, sem saber, salvou outra coisa direto. Não pode sumir em silêncio.
    if (repetido && !mesmosValores(venda, enviado)) {
      throw new ApiRequestError({ code: 'VENDA_JA_SALVA', status: 409, message: `No lugar desta, já estava salva uma venda de ${reais(venda.totalCentavos)}.` });
    }
  },
  // Também com a tela fechada. As de outros dias só são buscadas se estiverem à vista.
  async depois(client) {
    void client.invalidateQueries({ queryKey: ESTOQUE });
    client.removeQueries({ queryKey: FINANCEIRO, type: 'inactive' });
    void client.invalidateQueries({ queryKey: FINANCEIRO });
    await buscarAgora(client, PEDRA, consultaDasVendas(''));
  },
};
export const valorDoEnvio = ({ corpo }: Envio): number => somar(FORMAS.map((qual) => (corpo as CorpoDaVenda)[CAMPO_DA_FORMA[qual]] ?? 0));

// O que espera na fila, menos o que já aparece na lista mostrada: nunca a mesma venda duas vezes. Fica fora do total, que é sempre o do servidor.
const vendasFora = (envios: Envio[], lista: VendasDoDia | undefined) =>
  envios.filter(({ id, tipo, situacao }) => tipo === TIPO_PEDRA && situacao !== 'recusado' && !lista?.vendas.some((venda) => venda.id === id));
export function useVendasEsperando(pessoaId: string, { data, dataUpdatedAt }: Pick<UseQueryResult<VendasDoDia>, 'data' | 'dataUpdatedAt'>): Envio[] {
  return vendasFora(useFilaSemSumir(useFila(pessoaId), dataUpdatedAt, (envios) => vendasFora(envios, data).length, PEDRA), data);
}

export const comItem = (venda: VendaAberta, item: ItemDaVenda): VendaAberta => ({ ...venda, modo: 'itens', itens: [...venda.itens, item] });

// Uma venda já gravada, no formato do formulário. Os dois modos começam com o que foi recebido: quem troca de modo não digita de novo.
export function vendaParaCorrigir({ totalCentavos, itens, ...gravada }: VendaNaPedra): VendaAberta {
  const textos = Object.fromEntries(FORMAS.map((qual) => [qual, gravada[CAMPO_DA_FORMA[qual]] > 0 ? mostrarPreco(gravada[CAMPO_DA_FORMA[qual]]) : ''])) as Textos;
  return {
    modo: itens.length > 0 ? 'itens' : 'total',
    total: mostrarPreco(totalCentavos),
    formas: { total: textos, itens: textos },
    itens: itens.map(({ nome, unidade, conteudo, quantidade, precoCentavos, produtoUnidadeId, unidadeId }) => ({
      chave: crypto.randomUUID(), nome, unidade, conteudo, quantidade, precoCentavos, ...(produtoUnidadeId !== null ? { produtoUnidadeId } : { unidadeId: unidadeId ?? '' }),
    })),
    envio: null,
  };
}

// A correção aberta, com o que já foi mudado. Fica à parte da venda em andamento, e continua ao ir adicionar um produto e voltar. Uma por vez.
type Correcao = { de: string; venda: VendaAberta } | null;
const useCorrecaoGuardada = () => useMemoria<Correcao>('correcao-da-venda', null);

// "Corrigir" em Vendas do dia começa do que está gravado, e não do que ficou de uma correção abandonada.
export function useRecomecarCorrecao() {
  const [, guardar] = useCorrecaoGuardada();
  return useCallback(() => guardar(null), [guardar]);
}

export function useVendaEmCorrecao(gravada: VendaNaPedra) {
  const [guardada, guardar] = useCorrecaoGuardada();
  const de = gravada.id;
  const [venda, setVenda] = useState(() => (guardada?.de === de ? guardada.venda : vendaParaCorrigir(gravada)));
  const atual = useRef(venda);
  // Também sem mudar nada: é aqui que a tela de adicionar põe o produto.
  useEffect(() => {
    guardar({ de, venda: atual.current });
  }, [de, guardar]);
  return {
    venda,
    mudar(parte: Partial<VendaAberta>) {
      atual.current = { ...atual.current, ...parte };
      setVenda(atual.current);
      guardar({ de, venda: atual.current });
    },
  };
}

// Para a tela de adicionar. `null` se a correção não está mais aberta, como depois de recarregar.
export function useAdicionarNaCorrecao(de: string | null): ((item: ItemDaVenda) => void) | null {
  const [guardada, guardar] = useCorrecaoGuardada();
  if (!guardada || guardada.de !== de) return null;
  return (item) => guardar((atual) => atual && { ...atual, venda: comItem(atual.venda, item) });
}

// Continua ao trocar de tela, e some ao recarregar ou trocar de conta. Nada disto vai para o aparelho.
export const useVendaGuardada = () => useMemoria('venda-na-pedra', VENDA_VAZIA);

// A venda em andamento, para a tela dela.
export function useVendaAberta() {
  const [guardada, guardar] = useVendaGuardada();
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso a tela tem o próprio valor.
  const [venda, setVenda] = useState(guardada);
  const atual = useRef(venda);

  function trocar(nova: VendaAberta) {
    atual.current = nova;
    setVenda(nova);
    guardar(nova);
  }
  // Quem saiu e voltou pode ter outra na memória.
  function mudarEnvio(id: string, novo: (envio: EnvioDaVenda) => EnvioDaVenda | null) {
    const com = (v: VendaAberta) => (v.envio?.id === id ? { ...v, envio: novo(v.envio) } : v);
    atual.current = com(atual.current);
    setVenda(com);
    guardar(com);
  }
  // Se a pessoa saiu, voltou e já digitou outra coisa, a memória fica como `outra` disser.
  function limpar({ envio, ...enviada }: VendaAberta, outra: (v: VendaAberta) => VendaAberta) {
    const corpo = JSON.stringify(corpoDaVenda({ ...enviada, envio }));
    guardar((v) => {
      if (v.envio?.id !== envio?.id) return v;
      return JSON.stringify(corpoDaVenda(v)) === corpo ? { ...VENDA_VAZIA, modo: v.modo } : outra(v);
    });
  }
  return {
    venda,
    mudar: (parte: Partial<VendaAberta>) => trocar({ ...atual.current, ...parte }),
    recomecar: () => trocar({ ...VENDA_VAZIA, modo: atual.current.modo }),
    // A cada toque em salvar. O `id` continua, porque é ele que evita duplicar. A hora do primeiro toque só vale para a mesma venda:
    // quem desistiu de uma e digitou outra no dia seguinte não pode gravá-la na véspera.
    comecarEnvio(): VendaAberta & { envio: EnvioDaVenda } {
      const { envio: antes } = atual.current;
      const corpo = JSON.stringify(corpoDaVenda(atual.current));
      const envio =
        antes?.corpos.at(-1) === corpo ? antes : { id: antes?.id ?? crypto.randomUUID(), desde: Date.now(), corpos: [...(antes?.corpos ?? []), corpo], direto: antes?.direto ?? false };
      const nova = { ...atual.current, envio };
      trocar(nova);
      return nova;
    },
    irDireto: (id: string) => mudarEnvio(id, (envio) => ({ ...envio, direto: true })),
    // O próximo toque é outra venda.
    soltarEnvio: (id: string) => mudarEnvio(id, () => null),
    // Está na fila, que cuida dela: o que houver de diferente é outra venda.
    guardou: (enviada: VendaAberta) => limpar(enviada, (v) => ({ ...v, envio: null })),
    // Gravada. A outra continua com o `id`: ao salvar, a pessoa fica sabendo desta.
    esquecer: (enviada: VendaAberta) => limpar(enviada, (v) => v),
  };
}

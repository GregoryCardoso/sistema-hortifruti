import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ESTOQUE, LISTA } from '@/lib/catalogo';
import { lerPreco } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';
import { subtotal } from '@/lib/quantidade';
import { METODOS } from '@/lib/recebimentos';
import { venderNaPedra, verVendasDaPedra } from '@/services/api';
import type { CorpoDaVenda, Metodo, VendaNaPedra } from '@/types/api';

const PEDRA = ['pedra'];
export const MUDA_COM_VENDA = [PEDRA, ESTOQUE];
// `data` vazia é hoje.
export const useVendasDoDia = (data: string) =>
  useQuery({ queryKey: [...PEDRA, data], queryFn: ({ signal }) => verVendasDaPedra(data, signal), placeholderData: keepPreviousData, ...LISTA });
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
// `id` e `desde`, a hora do primeiro toque em salvar, ficam até a venda ser gravada: repetir depois de uma resposta perdida não grava duas.
export type VendaAberta = { modo: Modo; total: string; formas: Record<Modo, Textos>; itens: ItemDaVenda[]; id: string | null; desde: number | null };
const SEM_FORMAS: Textos = { pix: '', dinheiro: '', cartao: '' };
export const VENDA_VAZIA: VendaAberta = { modo: 'total', total: '', formas: { total: SEM_FORMAS, itens: SEM_FORMAS }, itens: [], id: null, desde: null };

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

// O que ficou gravado é o que foi enviado agora? O servidor devolve os itens em outra ordem.
export function mesmaVenda(gravada: VendaNaPedra, enviada: VendaAberta): boolean {
  const { centavos } = contaDaVenda(enviada);
  const emTexto = (itens: Pick<ItemDaVenda, 'nome' | 'unidade' | 'conteudo' | 'quantidade' | 'precoCentavos'>[]) =>
    JSON.stringify(itens.map(({ nome, unidade, conteudo, quantidade, precoCentavos }) => JSON.stringify([nome, unidade, conteudo, quantidade, precoCentavos])).sort());
  return FORMAS.every((qual) => gravada[CAMPO_DA_FORMA[qual]] === centavos[qual]) && emTexto(gravada.itens) === emTexto(enviada.modo === 'itens' ? enviada.itens : []);
}

// No formato que a fila do aparelho usa. Repetir é seguro: a API devolve o que está gravado com aquele `id`.
export const enviarVenda = ({ id, pessoaId, corpo, haSegundos }: { id: string; pessoaId: string; corpo: CorpoDaVenda; haSegundos: number }) => venderNaPedra({ id, pessoaId, haSegundos, ...corpo });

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
  const semEnvio = (id: string) => (v: VendaAberta) => (v.id === id ? { ...v, id: null, desde: null } : v);
  return {
    venda,
    mudar: (parte: Partial<VendaAberta>) => trocar({ ...atual.current, ...parte }),
    recomecar: () => trocar({ ...VENDA_VAZIA, modo: atual.current.modo }),
    // No primeiro toque em salvar. Nos outros, os mesmos.
    comecarEnvio(): VendaAberta & { id: string; desde: number } {
      const nova = { ...atual.current, id: atual.current.id ?? crypto.randomUUID(), desde: atual.current.desde ?? Date.now() };
      trocar(nova);
      return nova;
    },
    // O próximo toque é outra venda. Quem saiu e voltou pode ter outra na memória.
    soltarEnvio(id: string) {
      atual.current = semEnvio(id)(atual.current);
      setVenda(semEnvio(id));
      guardar(semEnvio(id));
    },
    // Gravada. Se a pessoa saiu, voltou e já digitou outra coisa, a memória fica como está.
    esquecer(enviada: VendaAberta) {
      const corpo = JSON.stringify(corpoDaVenda(enviada));
      guardar((v) => (v.id === enviada.id && JSON.stringify(corpoDaVenda(v)) === corpo ? { ...VENDA_VAZIA, modo: v.modo } : v));
    },
  };
}

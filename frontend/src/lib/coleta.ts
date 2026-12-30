import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ler, salvar } from '@/lib/aparelho';
import { semAcento } from '@/lib/busca';
import { LISTA } from '@/lib/catalogo';
import { lerGuardado } from '@/lib/quemEntrou';
import { mostrarQuantidade } from '@/lib/quantidade';
import { verColeta, verOpcoesDaColeta } from '@/services/api';
import type { Coleta, LancamentoDaColeta, LinhaDaColeta } from '@/types/api';

const COLETA = ['coleta'];
export const MUDA_COM_LANCAMENTO = [COLETA];
// A data escolhida em Coleta, com o nome dela na memória: Lançar e Anular abrem o lançamento do mesmo dia.
export const DIA_DA_COLETA = 'data-da-coleta';

const textoOuNulo = (valor: unknown) => valor === null || typeof valor === 'string';
const textos = (...valores: unknown[]) => valores.every((valor) => typeof valor === 'string');
const ehLancamento = (l: Partial<LancamentoDaColeta> | null) =>
  textos(l?.id, l?.lancadoEm) && textoOuNulo(l?.fornecedor) && textoOuNulo(l?.motivoAnulacao) && typeof l?.quantidade === 'number' && typeof l.meu === 'boolean';
const ehLinha = (l: Partial<LinhaDaColeta> | null) =>
  textos(l?.tipo, l?.id, l?.nome, l?.unidade) && textoOuNulo(l?.conteudo) && textoOuNulo(l?.unidadeId) && typeof l?.coletado === 'number' && Array.isArray(l.lancamentos) && l.lancamentos.every(ehLancamento);
function ehColeta(valor: unknown): valor is Coleta {
  const lista = valor as Partial<Coleta> | null;
  return textos(lista?.hoje, lista?.ontem, lista?.data) && Array.isArray(lista?.linhas) && lista.linhas.every(ehLinha);
}

// A última lista vista, de qualquer data, para abrir sem internet (seção 10).
export const coletaDoAparelho = (usuarioId: string) => ler('coleta', usuarioId, ehColeta);

// `data` vazia é hoje. A resposta anterior continua até a nova chegar, para os dias não sumirem do campo da data.
export function useColeta(usuarioId: string, data: string) {
  const client = useQueryClient();
  return useQuery({
    queryKey: [...COLETA, usuarioId, data],
    queryFn: async ({ signal }) => {
      const lista = await verColeta(data, signal);
      // Resposta que chega depois de sair ou de trocar de conta não pode ficar no aparelho.
      if (!signal.aborted && lerGuardado()?.id === usuarioId) {
        salvar('coleta', usuarioId, lista);
        // A de hoje também pelo dia, para Lançar e Anular abrirem sem esperar.
        if (data === '') client.setQueryData([...COLETA, usuarioId, lista.data], lista);
      }
      return lista;
    },
    placeholderData: keepPreviousData,
    ...LISTA,
  });
}

export const OPCOES_DA_COLETA = ['opcoes-da-coleta'];
export const useOpcoesDaColeta = () => useQuery({ queryKey: OPCOES_DA_COLETA, queryFn: ({ signal }) => verOpcoesDaColeta(signal), ...LISTA });

// Os últimos fornecedores usados no dia, neste aparelho. O dia é o do servidor.
const ULTIMOS = 6;
type DoDia = { dia: string; ids: string[] };
const ehDoDia = (valor: unknown): valor is DoDia => {
  const lido = valor as Partial<DoDia> | null;
  return textos(lido?.dia) && Array.isArray(lido?.ids) && textos(...lido.ids);
};
export function fornecedoresDoDia(usuarioId: string, dia: string): string[] {
  const guardado = ler('fornecedores-do-dia', usuarioId, ehDoDia)?.valor;
  return guardado?.dia === dia ? guardado.ids : [];
}
export function lembrarFornecedor(usuarioId: string, dia: string, id: string): void {
  if (lerGuardado()?.id !== usuarioId) return;
  salvar('fornecedores-do-dia', usuarioId, { dia, ids: [id, ...fornecedoresDoDia(usuarioId, dia).filter((outro) => outro !== id)].slice(0, ULTIMOS) });
}

type Produto = Pick<LinhaDaColeta, 'nome' | 'unidade' | 'conteudo'>;
// "Tomate italiano, Caixa (20 kg)"
export const nomeDoProduto = ({ nome, unidade, conteudo }: Produto): string => `${nome}, ${unidade}${conteudo ? ` (${conteudo})` : ''}`;

export const linhaDoLancamento = (linhas: LinhaDaColeta[], id: string | null) => linhas.find(({ lancamentos }) => lancamentos.some((l) => l.id === id));
// O mesmo produto em outro dia. O escrito à mão é o mesmo pelo nome e pela unidade, como na soma.
const chaveDoNome = (nome: string) => semAcento(nome).trim().replace(/\s+/g, ' ');
export const mesmaLinha = (linhas: LinhaDaColeta[], produto: { produtoUnidadeId: string } | { nome: string; unidadeId: string }) =>
  linhas.find((l) =>
    'produtoUnidadeId' in produto
      ? l.tipo === 'produto' && l.id === produto.produtoUnidadeId
      : l.tipo === 'escrito' && l.unidadeId === produto.unidadeId && chaveDoNome(l.nome) === chaveDoNome(produto.nome)
  );

// "10, de João e Maria". Só os que contam. Sem fornecedor, só a marcação de antes de ele existir.
export function resumoDaLinha({ coletado, lancamentos }: LinhaDaColeta): string {
  const valem = lancamentos.filter(({ motivoAnulacao }) => motivoAnulacao === null);
  const nomes = [...new Set(valem.flatMap(({ fornecedor }) => fornecedor ?? []))];
  const de = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0];
  const semNome = valem.some(({ fornecedor }) => fornecedor === null);
  return [mostrarQuantidade(coletado), de && `de ${de}`, semNome && (de ? 'e uma parte sem fornecedor' : 'sem fornecedor')].filter(Boolean).join(', ');
}

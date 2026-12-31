import { hashKey, queryOptions, useQuery, type Query, type UseQueryResult } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ler, salvar } from '@/lib/aparelho';
import { buscarAgora } from '@/lib/buscarAgora';
import { ESTOQUE, FINANCEIRO, LISTA, NOTAS, SO_AO_ABRIR } from '@/lib/catalogo';
import { diaDaSemana, hojeEmSaoPaulo, somarDias } from '@/lib/datas';
import { useFila, type Envio, type TipoDeEnvio } from '@/lib/fila';
import { lerGuardado } from '@/lib/quemEntrou';
import { telaDaEntrega } from '@/lib/telas';
import { useFilaSemSumir } from '@/lib/useFilaSemSumir';
import { entregarNota, semResposta, verEntrega, verEntregas } from '@/services/api';
import type { Entregas, NotaDaEntrega, NotaDaLista } from '@/types/api';

// O texto pode ser de outra versão do app, ou estar estragado: um dia que não existe derrubaria a tela.
const textos = (...valores: unknown[]) => valores.every((valor) => typeof valor === 'string');
const numeros = (...valores: unknown[]) => valores.every((valor) => typeof valor === 'number');
const ehDia = (valor: unknown) => typeof valor === 'string' && /^\d{4}-\d\d-\d\d$/.test(valor) && !Number.isNaN(Date.parse(valor));
const ehInstante = (valor: unknown) => typeof valor === 'string' && !Number.isNaN(Date.parse(valor));
const todos = <T,>(lista: T[] | undefined, serve: (um: Partial<T> | null) => boolean) => Array.isArray(lista) && lista.every(serve);
const ehNota = (n: Partial<NotaDaLista> | null) => textos(n?.id, n?.cliente, n?.endereco, n?.status) && ehDia(n?.dataEntrega) && numeros(n?.numero, n?.totalCentavos, n?.pendencias);
const ehInteira = (n: Partial<NotaDaEntrega> | null) =>
  ehNota(n) && textos(n?.marca) && n?.entregueEm === null &&
  todos(n.pedidos, (p) =>
    textos(p?.id, p?.status) && ehInstante(p?.criadoEm) &&
    todos(p?.itens, (i) => textos(i?.id, i?.nome, i?.unidade, i?.situacao) && numeros(i?.quantidade, i?.quantidadePedida) && todos(i?.mudancas, (m) => ehInstante(m?.em) && numeros(m?.qtdAntes, m?.qtdDepois)))
  );
function ehEntregas(valor: unknown): valor is Entregas {
  const lido = valor as Partial<Entregas> | null;
  return ehDia(lido?.hoje) && ehDia(lido?.amanha) && [lido?.emRota, lido?.paraSair, lido?.entreguesHoje].every((lista) => todos(lista, ehNota)) && todos(lido?.notas, ehInteira);
}

// Vista em outro dia, "hoje" passou a ser outro. Sem o servidor, vale o dia do aparelho, nunca antes do que ele disse.
function deHoje(vistas: Entregas): Entregas {
  const daqui = hojeEmSaoPaulo();
  return daqui <= vistas.hoje ? vistas : { ...vistas, hoje: daqui, amanha: somarDias(daqui, 1), entreguesHoje: [] };
}

// Começam por `notas`: toda gravação que esquece as notas atualiza Entregas também.
// A última vista fica no aparelho, para entregar sem internet (seção 10). A foto de entrega já feita nunca fica.
const consultaDasEntregas = (usuarioId: string) =>
  queryOptions({
    queryKey: [...NOTAS, 'entregas', usuarioId],
    queryFn: async ({ signal }) => {
      const entregas = await verEntregas(signal);
      // Resposta que chega depois de sair ou de trocar de conta não pode ficar no aparelho.
      if (!signal.aborted && lerGuardado()?.id === usuarioId) salvar('entregas', usuarioId, entregas);
      return entregas;
    },
    ...LISTA,
  });

// A consulta perde o erro ao ser refeita. Guardado até a resposta, a cópia do aparelho não pisca.
function useFalha({ error, isFetching }: Pick<UseQueryResult, 'error' | 'isFetching'>) {
  const [ultima, setUltima] = useState<Error | null>(null);
  if (!isFetching && ultima !== error) setUltima(error);
  const falha = error ?? (isFetching ? ultima : null);
  return { falha, semRede: falha !== null && semResposta(falha) };
}
const useCopia = (usuarioId: string, semRede: boolean) => useMemo(() => (semRede ? ler('entregas', usuarioId, ehEntregas) : null), [semRede, usuarioId]);

export const SEM_COPIA = 'Sem internet. Abra Entregas uma vez com internet para poder entregar sem ela.';

// Sem resposta do servidor, a última lista vista. `em` é quando.
export function useEntregas(usuarioId: string) {
  const consulta = useQuery(consultaDasEntregas(usuarioId));
  const { data, dataUpdatedAt, refetch } = consulta;
  const { falha, semRede } = useFalha(consulta);
  const copia = useCopia(usuarioId, semRede);
  const vista = data ? { valor: data, em: dataUpdatedAt } : copia;
  return { lista: vista && (semRede ? deHoje(vista.valor) : vista.valor), em: vista?.em ?? 0, falha, semRede, refetch };
}
// Em Sair para a rota, nada se move com a tela aberta. Quem confere as marcadas é a API.
export const useParaSair = () => useQuery({ queryKey: [...NOTAS, 'para-sair'], queryFn: ({ signal }) => verEntregas(signal), ...SO_AO_ABRIR });
export const consultaDaEntrega = (id: string) => queryOptions({ queryKey: [...NOTAS, 'entrega', id], queryFn: ({ signal }) => verEntrega(id, signal), ...LISTA });

// Sem resposta do servidor, a nota da cópia do aparelho, se for a mais nova. `deAgora`: veio do servidor com esta tela já aberta.
export function useEntrega(usuarioId: string, id: string) {
  const consulta = useQuery(consultaDaEntrega(id));
  const { data, dataUpdatedAt, refetch } = consulta;
  const { falha, semRede } = useFalha(consulta);
  const copia = useCopia(usuarioId, semRede);
  const daCopia = copia?.valor.notas.find((nota) => nota.id === id);
  const usarCopia = copia && daCopia && (!data || copia.em > dataUpdatedAt);
  const vista = usarCopia ? { nota: daCopia, em: copia.em } : { nota: data, em: dataUpdatedAt };
  return { ...vista, falha, semRede, refetch, temCopia: copia !== null, deAgora: consulta.isFetchedAfterMount && !consulta.isFetching && !falha };
}

export const MUDA_COM_ENTREGA = [NOTAS, ESTOQUE, FINANCEIRO];

// A entrega na fila do aparelho.
export const TIPO_ENTREGA = 'entrega';
type CorpoDaEntrega = Parameters<typeof entregarNota>[0]['corpo'];
export type EnvioDaEntrega = Envio & { corpo: CorpoDaEntrega };
const ehEntrega = (envio: Envio): envio is EnvioDaEntrega => {
  const corpo = envio.corpo as Partial<CorpoDaEntrega> | null;
  return envio.tipo === TIPO_ENTREGA && textos(corpo?.notaId, corpo?.marca) && corpo?.foto instanceof Blob;
};

// Um formulário aberto não se move sozinho: ele só busca ao abrir.
const naoMexer = (query: Query) => query.observers.some(({ options }) => options.refetchOnWindowFocus === false);

export const envioDaEntrega: TipoDeEnvio = {
  desfaz: false,
  pesado: true,
  aoTirar: 'A entrega não foi gravada, e a foto será apagada deste aparelho.',
  dica: ({ situacao, codigo }) => (situacao !== 'recusado' || codigo === 'JA_ENTREGUE' || codigo === 'NOTA_MUDOU' ? null : 'Se você deixou a mercadoria, avise o dono.'),
  conferir: (envio) => (envio.codigo === 'NOTA_MUDOU' && ehEntrega(envio) ? { texto: 'Conferir a nota', caminho: telaDaEntrega(envio.corpo.notaId) } : null),
  enviar: async ({ id, pessoaId, corpo, haSegundos }) => void (await entregarNota({ id, pessoaId, corpo: corpo as CorpoDaEntrega, haSegundos })),
  // A lista vem por último: se ela falhar, a entrega continua aparecendo como "já chegou".
  async depois(client, pessoaId) {
    const lista = consultaDasEntregas(pessoaId);
    const outra = ({ queryHash }: Query) => queryHash !== hashKey(lista.queryKey);
    for (const queryKey of MUDA_COM_ENTREGA) {
      client.removeQueries({ queryKey, type: 'inactive', predicate: outra });
      void client.invalidateQueries({ queryKey, predicate: (query) => outra(query) && !naoMexer(query) });
    }
    await buscarAgora(client, lista.queryKey, lista);
  },
};

// Tudo que esta pessoa tem de uma nota na fila. `lida` é `false` enquanto o aparelho não respondeu.
export function useEnviosDaNota(pessoaId: string | null, notaId: string) {
  const fila = useFila(pessoaId);
  return { lida: fila !== undefined, envios: (fila ?? []).filter(ehEntrega).filter(({ corpo }) => corpo.notaId === notaId) };
}

// As entregas que esperam na fila, menos as que a lista já mostra como entregues.
const entregasFora = (envios: Envio[], lista: Entregas | null) =>
  envios.filter(ehEntrega).filter(({ situacao, corpo }) => situacao !== 'recusado' && !lista?.entreguesHoje.some(({ id }) => id === corpo.notaId));
export const useEntregasEsperando = (pessoaId: string, { lista, em }: Pick<ReturnType<typeof useEntregas>, 'lista' | 'em'>): EnvioDaEntrega[] =>
  entregasFora(useFilaSemSumir(useFila(pessoaId), em, (envios) => entregasFora(envios, lista).length, consultaDasEntregas(pessoaId).queryKey), lista);

export type GrupoDoDia = { titulo: string; notas: NotaDaLista[] };

// As de dia passado em um grupo só; depois, um por dia. Os grupos e as notas ficam na ordem em que vieram.
export function porDia(notas: NotaDaLista[], { hoje, amanha }: Pick<Entregas, 'hoje' | 'amanha'>): GrupoDoDia[] {
  const tituloDe = ({ dataEntrega: dia }: NotaDaLista) => {
    if (dia < hoje) return 'Atrasadas';
    if (dia === hoje) return `Hoje, ${diaDaSemana(dia)}`;
    return dia === amanha ? `Amanhã, ${diaDaSemana(dia)}` : diaDaSemana(dia);
  };
  const grupos = new Map<string, NotaDaLista[]>();
  for (const nota of notas) grupos.set(tituloDe(nota), [...(grupos.get(tituloDe(nota)) ?? []), nota]);
  return [...grupos].map(([titulo, doGrupo]) => ({ titulo, notas: doGrupo }));
}

// Só o endereço, e só no toque: o nome do cliente e a referência não saem daqui.
export const enderecoNoMapa = (endereco: string): string => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: endereco })}`;

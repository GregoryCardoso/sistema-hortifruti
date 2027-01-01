'use client';

import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import { linhaDoLancamento } from '@/lib/coleta';
import { useQuemEntrou } from '@/lib/sessao';
import { COLETA } from '@/lib/telas';
import type { Coleta, LancamentoDaColeta, LinhaDaColeta, Usuario } from '@/types/api';
import { useColetaAberta } from './useColetaAberta';

export const SemLancamento = ({ texto }: { texto: string }) => <NaoEncontrado texto={texto} caminho={COLETA} acao="Ver coleta" />;

// `linha` tem o nome do próprio lançamento: a soma junta "Jiló" e "jilo", e mostra um só.
export type Visto = { dia: string; linha: LinhaDaColeta; lancamento: LancamentoDaColeta };
type Props = { jaAnulado: string; semPoder: string; children: (visto: Visto, usuario: Usuario) => ReactNode };

// O que o lançamento não traz, só na cópia antiga do aparelho, é o da linha.
function comNomeDoLancamento(linha: LinhaDaColeta, { nome = linha.nome, unidade = linha.unidade, conteudo = linha.conteudo }: LancamentoDaColeta): LinhaDaColeta {
  return { ...linha, nome, unidade, conteudo };
}

function Aberto({ id, lista: { data: dia, linhas }, usuario, jaAnulado, semPoder, children }: Props & { id: string; lista: Coleta; usuario: Usuario }) {
  const linha = linhaDoLancamento(linhas, id);
  // O de quando a tela abriu: depois de gravar, a lista muda antes de a tela trocar.
  const [aberto, setAberto] = useState<Visto | null>(null);
  const lancamento = linha?.lancamentos.find((l) => l.id === id);
  if (!aberto && linha && lancamento) setAberto({ dia, linha: comNomeDoLancamento(linha, lancamento), lancamento });
  if (!aberto) return <SemLancamento texto="Lançamento não encontrado." />;
  if (aberto.lancamento.motivoAnulacao !== null) return <SemLancamento texto={jaAnulado} />;
  if (!aberto.lancamento.meu && usuario.papel !== 'admin') return <SemLancamento texto={semPoder} />;
  return children(aberto, usuario);
}

function Tela({ usuario, id, ...resto }: Props & { usuario: Usuario; id: string }) {
  const { consulta } = useColetaAberta(usuario.id);
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(lista) => <Aberto id={id} lista={lista} usuario={usuario} {...resto} />}
    </Consulta>
  );
}

// O lançamento do endereço, para anular ou corrigir.
export default function AbrirLancamento(props: Props) {
  const { usuario } = useQuemEntrou();
  const id = useSearchParams().get('lancamento');
  if (!usuario) return null;
  return id ? <Tela key={`${usuario.id} ${id}`} usuario={usuario} id={id} {...props} /> : <SemLancamento texto="Lançamento não encontrado." />;
}

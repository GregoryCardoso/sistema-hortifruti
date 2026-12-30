'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { linhaDoLancamento, MUDA_COM_LANCAMENTO, nomeDoProduto } from '@/lib/coleta';
import { useGravacao } from '@/lib/envio';
import { reverSessao, useQuemEntrou } from '@/lib/sessao';
import { COLETA, telaDeLancar } from '@/lib/telas';
import { anularLancamento, ApiRequestError } from '@/services/api';
import type { Coleta, LancamentoDaColeta, LinhaDaColeta, Usuario } from '@/types/api';
import styles from '../Coleta.module.css';
import { textoDoLancamento } from '../Lancados';
import { useColetaAberta } from '../useColetaAberta';

const PRONTOS = ['Quantidade errada', 'Fornecedor errado', 'Produto errado'];

const Sumiu = () => <NaoEncontrado texto="Lançamento não encontrado." caminho={COLETA} acao="Ver coleta" />;

type Visto = { dia: string; linha: LinhaDaColeta; lancamento: LancamentoDaColeta };

function FormularioDeAnular({ usuario, dia, linha, lancamento }: Visto & { usuario: Usuario }) {
  const client = useQueryClient();
  // A linha antiga, sem unidade, não abre Lançar.
  const volta = linha.unidadeId === null ? COLETA : telaDeLancar({ lancamento: lancamento.id, dia });
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: volta, muda: MUDA_COM_LANCAMENTO });
  const { escolha, grupo, campo, conferir } = useMotivo(erro, limparErro);

  async function anular(motivo: string) {
    try {
      await anularLancamento(lancamento.id, { motivo, pessoaId: usuario.id });
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'OUTRA_PESSOA') reverSessao(client);
      throw err;
    }
  }

  function aoEnviar() {
    const motivo = conferir();
    if (motivo !== null) void gravar({ acao: () => anular(motivo), aviso: 'Lançamento anulado.', sujeito: 'O lançamento', feito: 'anulado' });
  }

  return (
    <Formulario erro={erro && !escolha.doCampo ? erro.message : undefined} botao="Anular lançamento" enviando={enviando} onEnviar={aoEnviar}>
      <div>
        <h2 className={styles.titulo}>{nomeDoProduto(linha)}</h2>
        <p>{textoDoLancamento(lancamento)}</p>
      </div>
      <p>Ele deixa de contar e continua na lista, como anulado. Depois, lance de novo do jeito certo.</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

function Aberto({ id, lista: { data: dia, linhas }, usuario }: { id: string; lista: Coleta; usuario: Usuario }) {
  const linha = linhaDoLancamento(linhas, id);
  // O de quando a tela abriu: depois de anular, a lista muda antes de a tela trocar.
  const [aberto, setAberto] = useState<Visto | null>(null);
  if (!aberto && linha) setAberto({ dia, linha, lancamento: linha.lancamentos.find((l) => l.id === id)! });
  if (!aberto) return <Sumiu />;
  if (aberto.lancamento.motivoAnulacao !== null) return <NaoEncontrado texto="Este lançamento já foi anulado." caminho={COLETA} acao="Ver coleta" />;
  if (!aberto.lancamento.meu && usuario.papel !== 'admin') return <NaoEncontrado texto="Só quem lançou ou o dono pode anular." caminho={COLETA} acao="Ver coleta" />;
  return <FormularioDeAnular usuario={usuario} {...aberto} />;
}

function Tela({ usuario, id }: { usuario: Usuario; id: string }) {
  const { consulta } = useColetaAberta(usuario.id);
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(lista) => <Aberto id={id} lista={lista} usuario={usuario} />}
    </Consulta>
  );
}

export default function AnularLancamento() {
  const { usuario } = useQuemEntrou();
  const id = useSearchParams().get('lancamento');
  if (!usuario) return null;
  return id ? <Tela key={`${usuario.id} ${id}`} usuario={usuario} id={id} /> : <Sumiu />;
}

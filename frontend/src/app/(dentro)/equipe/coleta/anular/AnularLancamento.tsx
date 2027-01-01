'use client';

import { useQueryClient } from '@tanstack/react-query';
import EscolherMotivo, { useMotivo } from '@/components/EscolherMotivo';
import Formulario from '@/components/ui/Formulario';
import { MUDA_COM_LANCAMENTO, nomeDoProduto } from '@/lib/coleta';
import { useGravacao } from '@/lib/envio';
import { reverSessao } from '@/lib/sessao';
import { COLETA, telaDeLancar } from '@/lib/telas';
import { anularLancamento, ApiRequestError } from '@/services/api';
import type { Usuario } from '@/types/api';
import styles from '../Coleta.module.css';
import AbrirLancamento, { type Visto } from '../AbrirLancamento';
import { textoDoLancamento } from '../Lancados';

const PRONTOS = ['Quantidade errada', 'Fornecedor errado', 'Produto errado'];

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
      <p>{`Ele deixa de contar e continua na lista, como anulado. ${lancamento.fornecedor === null ? 'Depois, lance de novo do jeito certo.' : 'Para só mudar o que está errado, volte e toque em Corrigir.'}`}</p>
      <EscolherMotivo prontos={PRONTOS} {...{ escolha, grupo, campo }} />
    </Formulario>
  );
}

export default function AnularLancamento() {
  return (
    <AbrirLancamento jaAnulado="Este lançamento já foi anulado." semPoder="Só quem lançou ou o dono pode anular.">
      {(visto, usuario) => <FormularioDeAnular usuario={usuario} {...visto} />}
    </AbrirLancamento>
  );
}

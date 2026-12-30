'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Formulario from '@/components/ui/Formulario';
import Marcar from '@/components/ui/Marcar';
import { linhaDoLancamento, MUDA_COM_LANCAMENTO, nomeDoProduto } from '@/lib/coleta';
import { useGravacao } from '@/lib/envio';
import { useQuemEntrou } from '@/lib/sessao';
import { COLETA, telaDeLancar } from '@/lib/telas';
import { anularLancamento } from '@/services/api';
import type { Coleta, LancamentoDaColeta, LinhaDaColeta, Usuario } from '@/types/api';
import styles from '../Coleta.module.css';
import { textoDoLancamento } from '../Lancados';
import { useColetaAberta } from '../useColetaAberta';

const PRONTOS = ['Quantidade errada', 'Fornecedor errado', 'Produto errado'];
const OUTRO = 'outro';

const Sumiu = () => <NaoEncontrado texto="Lançamento não encontrado." caminho={COLETA} acao="Ver coleta" />;

type Visto = { dia: string; linha: LinhaDaColeta; lancamento: LancamentoDaColeta };

function FormularioDeAnular({ dia, linha, lancamento }: Visto) {
  // A linha antiga, sem unidade, não abre Lançar.
  const volta = linha.unidadeId === null ? COLETA : telaDeLancar({ lancamento: lancamento.id, dia });
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: volta, muda: MUDA_COM_LANCAMENTO });
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [escrito, setEscrito] = useState('');
  const [conferiu, setConferiu] = useState(false);
  const id = useId();
  const grupo = useRef<HTMLFieldSetElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const semMotivo = conferiu && escolhido === null;
  const doCampo = escolhido === OUTRO && erro?.field === 'motivo' ? erro.message : undefined;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'motivo') campo.current?.focus();
  }, [erro]);

  function escolher(motivo: string) {
    setEscolhido(motivo);
    setConferiu(false);
    limparErro();
  }

  function aoEnviar() {
    setConferiu(true);
    if (escolhido === null) return grupo.current?.focus();
    const motivo = escolhido === OUTRO ? escrito : escolhido;
    void gravar({ acao: () => anularLancamento(lancamento.id, motivo), aviso: 'Lançamento anulado.', sujeito: 'O lançamento', feito: 'anulado' });
  }

  return (
    <Formulario erro={erro && !doCampo ? erro.message : undefined} botao="Anular lançamento" enviando={enviando} onEnviar={aoEnviar}>
      <div>
        <h2 className={styles.titulo}>{nomeDoProduto(linha)}</h2>
        <p>{textoDoLancamento(lancamento)}</p>
      </div>
      <p>Ele deixa de contar e continua na lista, como anulado. Depois, lance de novo do jeito certo.</p>
      <fieldset ref={grupo} tabIndex={-1} className={styles.grupo} aria-describedby={semMotivo ? id : undefined}>
        <legend>Motivo</legend>
        <div>
          {PRONTOS.map((motivo) => (
            <Marcar key={motivo} type="radio" name="motivo" rotulo={motivo} checked={escolhido === motivo} onChange={() => escolher(motivo)} />
          ))}
          <Marcar type="radio" name="motivo" rotulo="Outro motivo" checked={escolhido === OUTRO} onChange={() => escolher(OUTRO)} />
        </div>
        {escolhido === OUTRO && (
          <Campo ref={campo} rotulo="Escreva o motivo" name="escrito" autoComplete="off" maxLength={200} value={escrito} onChange={(event) => setEscrito(event.target.value)} erro={doCampo} />
        )}
        {semMotivo && <ErroDoCampo id={id}>Escolha o motivo.</ErroDoCampo>}
      </fieldset>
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
  return <FormularioDeAnular {...aberto} />;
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

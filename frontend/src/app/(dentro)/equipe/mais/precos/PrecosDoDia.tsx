'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Confirmacao from '@/components/Confirmacao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import { combina } from '@/lib/busca';
import { NOTAS, usePrecos } from '@/lib/catalogo';
import { diaDaSemana, diaEHora } from '@/lib/datas';
import { lerPreco, mostrarPreco, reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { useAviso, useMemoria } from '@/lib/memoria';
import { mostrarQuantidade } from '@/lib/quantidade';
import { PRECOS, telaDoPreco } from '@/lib/telas';
import { ApiRequestError, lancarPrecos } from '@/services/api';
import type { PrecoDoDia, PrecoNovo, PrecosDoDia as Dados, PrecosLancados } from '@/types/api';
import styles from './Precos.module.css';

// `visto` é o preço que estava na tela quando a pessoa começou a digitar. `mudou`: outra pessoa o trocou, e esta já foi avisada.
type Digitado = { texto: string; visto: number | null; mudou?: boolean };
type Digitados = Record<string, Digitado>;
const NADA: Digitados = {};
const NENHUM: ReadonlySet<string> = new Set();

const quantos = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const nomeDe = ({ nome, unidade, conteudo }: PrecoDoDia) => `${nome}, ${unidade}${conteudo ? ` (${conteudo})` : ''}`;

// O que está no campo e o que fazer com ele. Vazio só é erro onde já havia preço: preço não é apagado, só trocado.
function montarLinha(preco: PrecoDoDia, digitado: Digitado | undefined) {
  const { precoCentavos, itensSemPreco, produtoUnidadeId } = preco;
  const texto = digitado?.texto ?? (precoCentavos === null ? '' : mostrarPreco(precoCentavos));
  const intocada = texto.trim() === '' && precoCentavos === null;
  const lido = lerPreco(texto);
  const visto = digitado ? digitado.visto : precoCentavos;
  const novo: PrecoNovo | null =
    'centavos' in lido && (lido.centavos !== precoCentavos || itensSemPreco > 0)
      ? { produtoUnidadeId, valorCentavos: lido.centavos, ...(visto !== null && { vistoCentavos: visto }) }
      : null;
  return { preco, digitado, texto, novo, erro: !intocada && 'erro' in lido ? lido.erro : undefined, mudou: digitado !== undefined && (digitado.mudou || visto !== precoCentavos) };
}
type Linha = ReturnType<typeof montarLinha>;

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

type PropsDoSalvar = {
  linhas: Linha[];
  conferir: () => boolean;
  buscar: () => Promise<Dados | undefined>;
  esquecer: (enviados: PrecoNovo[]) => void;
  aoSalvar: (resultado: PrecosLancados) => void;
  aoMudar: (mensagem: string, enviados: PrecoNovo[], agora: PrecoDoDia[]) => void;
};

// O botão e a pergunta. Recomeça a cada resposta que fecha a pergunta: o envio que deu certo fica ocupado até a tela trocar, e aqui ela não troca.
function Salvar({ linhas, conferir, buscar, esquecer, aoSalvar, aoMudar }: PropsDoSalvar) {
  // Quem busca a lista de novo é a própria ação, para a pergunta só fechar com os preços novos na tela. O preço entra nas notas abertas.
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PRECOS, muda: [NOTAS] });
  const recusado = useRef<{ enviados: PrecoNovo[]; agora: PrecoDoDia[] } | null>(null);
  const novos = linhas.filter((linha) => linha.novo);
  const enviados = novos.map((linha) => linha.novo as PrecoNovo);
  const itens = novos.reduce((soma, { preco }) => soma + preco.itensSemPreco, 0);
  const deGraca = novos.filter(({ novo }) => novo?.valorCentavos === 0).map(({ preco }) => nomeDe(preco));

  const mudou = erro?.code === 'PRECO_JA_MUDOU' ? erro : null;
  useEffect(() => {
    if (mudou && recusado.current) aoMudar(mudou.message, recusado.current.enviados, recusado.current.agora);
    // Só quando o erro chega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mudou]);

  const salvar = () =>
    gravar({
      acao: async () => {
        try {
          const resultado = await lancarPrecos(enviados);
          esquecer(enviados);
          await buscar();
          return resultado;
        } catch (err) {
          if (err instanceof ApiRequestError && err.code === 'PRECO_JA_MUDOU') recusado.current = { enviados, agora: (await buscar())?.precos ?? [] };
          throw err;
        }
      },
      sujeito: 'A lista de preços',
      feito: 'salva',
      mostrar: aoSalvar,
    });

  return (
    <Confirmacao
      gatilho="Salvar preços"
      variante="principal"
      pergunta={`Salvar ${quantos(novos.length, 'preço', 'preços')}?`}
      explicacao={[
        itens > 0 && `${quantos(itens, 'item sem preço vai', 'itens sem preço vão')} receber o valor.`,
        'Item que já tem preço não muda.',
        deGraca.length > 0 && `${reais(0)} em ${deGraca.join('; ')}.`,
      ].filter(Boolean).join(' ')}
      acao="Salvar"
      enviando={enviando}
      erro={erro?.message}
      onAbrir={() => {
        limparErro();
        return conferir();
      }}
      onConfirmar={salvar}
    />
  );
}

function textoDoAviso({ precosSalvos, itensPreenchidos }: PrecosLancados): string {
  const partes = [
    precosSalvos > 0 && `${quantos(precosSalvos, 'preço salvo', 'preços salvos')}.`,
    itensPreenchidos > 0 && `${quantos(itensPreenchidos, 'item recebeu', 'itens receberam')} preço.`,
  ].filter(Boolean);
  return partes.join(' ') || 'Os preços já estavam salvos.';
}

function PrecosComBusca({ dados: { precos, avulsos }, buscar }: { dados: Dados; buscar: () => Promise<Dados | undefined> }) {
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso os campos têm o próprio valor.
  const [buscaGuardada, guardarBusca] = useMemoria('busca-de-precos', '');
  const [busca, setBusca] = useState(buscaGuardada);
  const [guardados, guardar] = useMemoria('precos-digitados', NADA);
  const [digitados, setDigitados] = useState(guardados);
  // Só reclama depois de sair do campo. O que ficou errado antes de trocar de tela já aparece errado.
  const [reclamados, setReclamados] = useState<ReadonlySet<string>>(() => new Set(Object.keys(guardados)));
  // Com `id`, aparece na linha do produto: no alto da página, quem está no campo não a veria.
  const [mensagem, setMensagem] = useState<{ texto: string; id?: string } | null>(null);
  // Um objeto novo a cada pedido de foco: no campo de um produto, na mensagem ou no título, perto do aviso.
  const [focar, setFocar] = useState<{ em: 'campo'; id: string } | { em: 'mensagem' | 'titulo' } | null>(null);
  const [vez, setVez] = useState(0);
  const { avisar } = useAviso();
  const campos = useRef(new Map<string, HTMLInputElement>());
  const daMensagem = useRef<HTMLParagraphElement>(null);

  // Depois de a busca ser limpa: só então o campo escondido por ela existe.
  useEffect(() => {
    if (!focar) return;
    const alvo = focar.em === 'campo' ? campos.current.get(focar.id) : focar.em === 'mensagem' ? daMensagem.current : document.querySelector('h1');
    alvo?.focus();
    alvo?.scrollIntoView?.({ block: 'center' });
  }, [focar]);

  if (precos.length === 0 && avulsos.length === 0) return <p>Nenhum produto cadastrado.</p>;

  function buscarPor(texto: string) {
    setBusca(texto);
    guardarBusca(texto);
  }
  function mudar(como: (atuais: Digitados) => Digitados) {
    setDigitados(como);
    guardar(como);
  }
  const semEles = (ids: string[]) => (atuais: Digitados) => Object.fromEntries(Object.entries(atuais).filter(([id]) => !ids.includes(id)));
  const reclamar = (id: string, sim: boolean) => setReclamados((atuais) => new Set(sim ? [...atuais, id] : [...atuais].filter((outro) => outro !== id)));

  const serve = (preco: PrecoDoDia) => combina(busca, preco.nome, preco.categoria);
  function irPara(id: string) {
    if (!precos.some((preco) => preco.produtoUnidadeId === id && serve(preco))) buscarPor('');
    setFocar({ em: 'campo', id });
  }

  // Na ordem da tela.
  const linhas = [...precos.filter((preco) => preco.itensSemPreco > 0), ...precos.filter((preco) => preco.itensSemPreco === 0)].map((preco) =>
    montarLinha(preco, digitados[preco.produtoUnidadeId])
  );

  function conferir() {
    setMensagem(null);
    avisar(null);
    const erradas = linhas.filter((linha) => linha.erro).map(({ preco }) => preco.produtoUnidadeId);
    if (erradas.length > 0) {
      setReclamados(new Set(erradas));
      irPara(erradas[0]);
      return false;
    }
    if (linhas.some((linha) => linha.novo)) return true;
    setMensagem({ texto: 'Nenhum preço para salvar.' });
    setFocar({ em: 'mensagem' });
    return false;
  }

  function aoSalvar(resultado: PrecosLancados) {
    avisar({ texto: textoDoAviso(resultado), tela: PRECOS });
    setDigitados(NADA);
    setReclamados(NENHUM);
    setVez(vez + 1);
    // A pergunta saiu da página com o foco, e o aviso fica no alto.
    setFocar({ em: 'titulo' });
  }

  // Nada é trocado sozinho: o digitado continua, e a linha mostra o preço de agora. Salvar de novo grava o digitado.
  function aoMudar(texto: string, enviados: PrecoNovo[], agora: PrecoDoDia[]) {
    const atual = new Map(agora.map((preco) => [preco.produtoUnidadeId, preco.precoCentavos]));
    const trocou = (id: string, visto: number | null) => atual.has(id) && atual.get(id) !== visto;
    mudar((digitadosAgora) =>
      Object.fromEntries(Object.entries(digitadosAgora).map(([id, d]) => [id, trocou(id, d.visto) ? { ...d, visto: atual.get(id) ?? null, mudou: true } : d]))
    );
    setVez(vez + 1);
    const primeiro = enviados.find(({ produtoUnidadeId, valorCentavos, vistoCentavos = null }) => trocou(produtoUnidadeId, vistoCentavos) && atual.get(produtoUnidadeId) !== valorCentavos);
    setMensagem({ texto, id: primeiro?.produtoUnidadeId });
    if (primeiro) irPara(primeiro.produtoUnidadeId);
    else setFocar({ em: 'mensagem' });
  }

  function aoSair({ preco: { produtoUnidadeId: id }, digitado, texto, erro }: Linha) {
    if (!digitado) return;
    // O aviso empurra o que vem abaixo. Se surgisse no meio do toque em outro campo, o toque se perderia.
    if (erro) return void setTimeout(() => reclamar(id, true));
    const lido = lerPreco(texto);
    const centavos = 'centavos' in lido ? lido.centavos : null;
    if (centavos === digitado.visto) mudar(semEles([id]));
    else if (centavos !== null) mudar((atuais) => ({ ...atuais, [id]: { ...digitado, texto: mostrarPreco(centavos) } }));
  }

  const lista = (daLista: Linha[]) => (
    <ul className={styles.linhas}>
      {daLista.map((linha) => {
        const { preco, digitado, texto, erro, mudou } = linha;
        const { produtoUnidadeId: id, disponivel, ativo, precoCentavos, desde, itensSemPreco } = preco;
        return (
          <li key={id} className={`${styles.linha} ${ativo ? '' : styles.desativada}`}>
            <span className={styles.nome}>{nomeDe(preco)}</span>
            {mensagem?.id === id && (
              <p role="alert" className={styles.mensagem}>
                {mensagem.texto}
              </p>
            )}
            {itensSemPreco > 0 && <span>{quantos(itensSemPreco, 'item sem preço', 'itens sem preço')}</span>}
            {!ativo && <span className={styles.etiqueta}>Desativado</span>}
            {!disponivel && <span className={styles.etiqueta}>Em falta</span>}
            {mudou && precoCentavos !== null && <span className={styles.etiqueta}>{`Preço de agora: ${reais(precoCentavos)}`}</span>}
            <Campo
              ref={(campo) => {
                if (!campo) return;
                campos.current.set(id, campo);
                return () => void campos.current.delete(id);
              }}
              rotulo="Preço em R$"
              aria-label={`Preço em R$ de ${nomeDe(preco)}`}
              name={`preco-${id}`}
              inputMode="decimal"
              autoComplete="off"
              maxLength={12}
              value={texto}
              onChange={(event) => {
                const novo = event.target.value;
                reclamar(id, false);
                mudar((atuais) => ({ ...atuais, [id]: { ...(digitado ?? { visto: precoCentavos }), texto: novo } }));
              }}
              onBlur={() => aoSair(linha)}
              erro={reclamados.has(id) ? erro : undefined}
              dica={desde ? `Desde ${diaEHora(desde)}` : 'Sem preço'}
            />
          </li>
        );
      })}
    </ul>
  );

  const achados = linhas.filter(({ preco }) => serve(preco));
  const esperando = achados.filter(({ preco }) => preco.itensSemPreco > 0);
  const outros = achados.filter(({ preco }) => preco.itensSemPreco === 0);
  const soDestaVez = avulsos.filter((item) => combina(busca, item.nome));
  return (
    <div className={styles.tela}>
      {mensagem && !mensagem.id && (
        <p ref={daMensagem} role="alert" tabIndex={-1} className={styles.mensagem}>
          {mensagem.texto}
        </p>
      )}
      <Campo
        rotulo="Buscar produto"
        type="search"
        name="busca"
        autoComplete="off"
        enterKeyHint="search"
        value={busca}
        onChange={(event) => buscarPor(event.target.value)}
      />
      <p className={styles.suave}>O preço vale até você trocar. Trocar não muda item que já tem preço.</p>
      {achados.length + soDestaVez.length === 0 && <p>{`Nenhum produto encontrado para “${busca.trim()}”.`}</p>}
      {soDestaVez.length > 0 && (
        <Secao titulo={`Só desta vez (${soDestaVez.length})`}>
          <Cartoes>
            {soDestaVez.map(({ id, nome, quantidade, unidade, cliente, dataEntrega }) => (
              <Cartao key={id} href={telaDoPreco(id)} titulo={`${nome}, ${mostrarQuantidade(quantidade)} ${unidade}`} detalhes={[cliente, `Entrega ${diaDaSemana(dataEntrega)}`]} />
            ))}
          </Cartoes>
        </Secao>
      )}
      {esperando.length > 0 && <Secao titulo={`Itens esperando preço (${esperando.length})`}>{lista(esperando)}</Secao>}
      {outros.length > 0 && <Secao titulo="Outros produtos">{lista(outros)}</Secao>}
      {precos.length > 0 && (
        <AcaoDaTela>
          <Salvar
            key={vez}
            linhas={linhas}
            conferir={conferir}
            buscar={buscar}
            // Só o que foi enviado: quem saiu e voltou antes da resposta pode ter digitado outro valor.
            esquecer={(enviados) => {
              const valores = new Map(enviados.map((novo) => [novo.produtoUnidadeId, novo.valorCentavos]));
              guardar((atuais) =>
                Object.fromEntries(
                  Object.entries(atuais).filter(([id, { texto }]) => {
                    const lido = lerPreco(texto);
                    return !('centavos' in lido && valores.get(id) === lido.centavos);
                  })
                )
              );
            }}
            aoSalvar={aoSalvar}
            aoMudar={aoMudar}
          />
        </AcaoDaTela>
      )}
    </div>
  );
}

export default function PrecosDoDia() {
  const consulta = usePrecos();
  return <Consulta consulta={consulta}>{(dados) => <PrecosComBusca dados={dados} buscar={async () => (await consulta.refetch()).data} />}</Consulta>;
}

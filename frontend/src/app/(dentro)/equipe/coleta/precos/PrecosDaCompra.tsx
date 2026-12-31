'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import AvisoReservado from '@/components/AvisoReservado';
import CampoDePreco from '@/components/CampoDePreco';
import Confirmacao from '@/components/Confirmacao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { COMPRAS, MUDA_COM_PRECO_DA_COMPRA, nomeDoProduto } from '@/lib/coleta';
import { comoEstao, comSalvos, lancamentosDe, mudouAntes, trocarNaLista, useCompras } from '@/lib/compras';
import { diaEHora, hojeEmSaoPaulo } from '@/lib/datas';
import { PRECO_MAXIMO, reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { useAviso, useMemoria } from '@/lib/memoria';
import { lerDigitado, trocou, usePrecosDigitados, type Digitado } from '@/lib/precosDigitados';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
import { PRECOS_DA_COMPRA } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import { lancarPrecosDaCompra } from '@/services/api';
import type { Compras, ComprasDoFornecedor, LancamentoComPreco, PrecoDaCompra } from '@/types/api';
import styles from '../../mais/precos/Precos.module.css';

const quantos = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const detalhes = ({ quantidade, lancadoEm, lancadoPor }: LancamentoComPreco) => `${mostrarQuantidade(quantidade)}, ${diaEHora(lancadoEm)}, ${lancadoPor}`;

// O que está no campo e o que fazer com ele. Só vai o que mudou.
function montarLinha(lancamento: LancamentoComPreco, digitado: Digitado | undefined) {
  const { id, quantidade, precoCentavos } = lancamento;
  const lida = lerDigitado(precoCentavos, digitado);
  const { centavos, visto } = lida;
  const novo: PrecoDaCompra | null = centavos !== null && centavos !== precoCentavos ? { lancamentoId: id, precoCentavos: centavos, ...(visto !== null && { vistoCentavos: visto }) } : null;
  return { lancamento, novo, total: centavos === null ? null : subtotal(quantidade, centavos), ...lida };
}
type Linha = ReturnType<typeof montarLinha>;

type PropsDoSalvar = {
  lista: Compras;
  linhas: Linha[];
  conferir: () => boolean;
  buscar: (salvos: PrecoDaCompra[]) => Promise<unknown>;
  esquecer: (enviados: PrecoDaCompra[]) => void;
  aoSalvar: (enviados: PrecoDaCompra[], salvos: number) => void;
  aoMudar: (mensagem: string, enviados: PrecoDaCompra[], agora: Map<string, LancamentoComPreco>) => void;
};

// O botão e a pergunta. Recomeça a cada resposta que fecha a pergunta: o envio que deu certo fica ocupado até a tela trocar, e aqui ela não troca.
function Salvar({ lista, linhas, conferir, buscar, esquecer, aoSalvar, aoMudar }: PropsDoSalvar) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PRECOS_DA_COMPRA, muda: MUDA_COM_PRECO_DA_COMPRA });
  const recusado = useRef<{ enviados: PrecoDaCompra[]; agora: Map<string, LancamentoComPreco> } | null>(null);
  const novos = linhas.filter((linha) => linha.novo);
  const enviados = novos.map((linha) => linha.novo as PrecoDaCompra);
  const deGraca = novos.filter(({ novo }) => novo?.precoCentavos === 0).map(({ lancamento }) => nomeDoProduto(lancamento));

  const mudou = mudouAntes(erro) ? erro : null;
  useEffect(() => {
    if (mudou && recusado.current) aoMudar(mudou.message, recusado.current.enviados, recusado.current.agora);
    // Só quando o erro chega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mudou]);

  const salvar = () =>
    gravar({
      acao: async () => {
        recusado.current = null;
        try {
          const { precosSalvos } = await lancarPrecosDaCompra(enviados);
          esquecer(enviados);
          // Antes de fechar a pergunta, para a lista já aparecer sem os que foram salvos.
          await buscar(enviados);
          return precosSalvos;
        } catch (err) {
          // Sem resposta agora, a pergunta continua aberta com o erro, e dá para tentar de novo.
          if (mudouAntes(err)) recusado.current = await comoEstao(enviados, lista).then((agora) => ({ enviados, agora }), () => null);
          throw err;
        }
      },
      sujeito: 'A lista de preços da compra',
      feito: 'salva',
      mostrar: (salvos) => aoSalvar(enviados, salvos),
    });

  return (
    <Confirmacao
      gatilho="Salvar preços"
      variante="principal"
      pergunta={`Salvar ${quantos(novos.length, 'preço', 'preços')}?`}
      explicacao={[deGraca.length > 0 && `${reais(0)} em ${deGraca.join('; ')}.`, 'Dá para mudar depois.'].filter(Boolean).join(' ')}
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

type PropsDaLinha = { linha: Linha; fornecedor: string; mensagem?: string; reclamar: boolean; campo: (el: HTMLInputElement | null) => void; onTocar: () => void; onDigitar: (texto: string) => void; onSair: () => void };

function LinhaDoPreco({ linha: { lancamento, texto, total, erro, mudou }, fornecedor, mensagem, reclamar, campo, onTocar, onDigitar, onSair }: PropsDaLinha) {
  const { id, quantidade, precoCentavos, daEncomenda, anteriorCentavos } = lancamento;
  const nome = nomeDoProduto(lancamento);
  return (
    <li className={styles.linha}>
      <span className={styles.nome}>{nome}</span>
      <span>{detalhes(lancamento)}</span>
      {mensagem && (
        <p role="alert" className={styles.mensagem}>
          {mensagem}
        </p>
      )}
      {mudou && precoCentavos !== null && <span className={styles.etiqueta}>{`Preço de agora: ${reais(precoCentavos)}`}</span>}
      <CampoDePreco
        ref={campo}
        rotulo="Preço em R$"
        aria-label={`Preço em R$ de ${nome}, de ${fornecedor}, ${detalhes(lancamento)}`}
        name={`preco-${id}`}
        quantidade={quantidade}
        total={total}
        vazio="Sem preço"
        value={texto}
        erro={reclamar ? erro : undefined}
        onFocus={onTocar}
        onChange={(event) => onDigitar(event.target.value)}
        onBlur={onSair}
      />
      {daEncomenda && <span className={styles.etiqueta}>Preço da encomenda</span>}
      {anteriorCentavos !== null && <span className={styles.suave}>{`Antes: ${reais(anteriorCentavos)}`}</span>}
    </li>
  );
}

const emTotal = (centavos: number) => `Total com preço: ${reais(centavos)}`;

// O total conta também o que está digitado e ainda não foi salvo, como o de cada linha.
function DoFornecedor({ fornecedor: { nome, lancamentos }, linhas, children }: { fornecedor: ComprasDoFornecedor; linhas: Linha[]; children: ReactNode }) {
  const id = useId();
  const total = linhas.reduce((soma, linha) => soma + (linha.total ?? 0), 0);
  const maior = lancamentos.reduce((soma, { quantidade }) => soma + subtotal(quantidade, PRECO_MAXIMO), 0);
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <div className={styles.dados}>
        <h2 id={id} className={styles.titulo}>
          {nome}
        </h2>
        <AvisoReservado normal={emTotal(total)} textos={[emTotal(maior)]} aviso={null} />
      </div>
      <ul className={styles.linhas}>{children}</ul>
    </section>
  );
}

function Lista({ daConsulta, buscar }: { daConsulta: Compras; buscar: (salvos: PrecoDaCompra[]) => Promise<unknown> }) {
  // Com um campo já tocado, o que a busca automática traz espera: a lista não muda debaixo do dedo de quem digita.
  // A nova entra ao salvar, ao mudar o que se mostra ou ao abrir de novo.
  const [presa, setPresa] = useState<Compras | null>(null);
  const lista = presa ?? daConsulta;
  const { digitados, reclamados, ...digitacao } = usePrecosDigitados('precos-da-compra');
  const [mensagem, setMensagem] = useState<{ texto: string; id?: string } | null>(null);
  // Um objeto novo a cada pedido de foco.
  const [focar, setFocar] = useState<{ em: 'campo'; id: string } | { em: 'mensagem' | 'titulo' } | null>(null);
  const [vez, setVez] = useState(0);
  const { avisar } = useAviso();
  const campos = useRef(new Map<string, HTMLInputElement>());
  const daMensagem = useRef<HTMLParagraphElement>(null);
  const toque = useToqueNaLinhaCerta();

  useEffect(() => {
    if (!focar) return;
    const alvo = focar.em === 'campo' ? campos.current.get(focar.id) : focar.em === 'mensagem' ? daMensagem.current : document.querySelector('h1');
    alvo?.focus();
    alvo?.scrollIntoView?.({ block: 'center' });
  }, [focar]);

  const linhas = new Map(lancamentosDe(lista).map((lancamento) => [lancamento.id, montarLinha(lancamento, digitados[lancamento.id])]));
  const emOrdem = [...linhas.values()];
  // Os do servidor, e não os da tela: digitar não muda a conta.
  const semPreco = lista.data === null ? lista.semPreco : emOrdem.filter(({ lancamento }) => lancamento.precoCentavos === null).length;

  function conferir() {
    setMensagem(null);
    avisar(null);
    const erradas = emOrdem.filter((linha) => linha.erro).map(({ lancamento }) => lancamento.id);
    if (erradas.length > 0) {
      digitacao.reclamarDe(erradas);
      setFocar({ em: 'campo', id: erradas[0] });
      return false;
    }
    if (emOrdem.some((linha) => linha.novo)) {
      setPresa(lista);
      return true;
    }
    setMensagem({ texto: 'Nenhum preço para salvar.' });
    setFocar({ em: 'mensagem' });
    return false;
  }

  function aoSalvar(enviados: PrecoDaCompra[], salvos: number) {
    avisar({ texto: salvos > 0 ? `${quantos(salvos, 'preço salvo', 'preços salvos')}.` : 'Os preços já estavam salvos.', tela: PRECOS_DA_COMPRA });
    // O digitado em outra vista da lista continua.
    digitacao.tirar(enviados.map(({ lancamentoId }) => lancamentoId));
    setPresa(null);
    setVez(vez + 1);
    // A pergunta saiu da página com o foco, e o aviso fica no alto.
    setFocar({ em: 'titulo' });
  }

  function aoMudar(texto: string, enviados: PrecoDaCompra[], agora: Map<string, LancamentoComPreco>) {
    const precos = new Map([...agora].map(([id, { precoCentavos }]) => [id, precoCentavos]));
    setPresa(trocarNaLista(lista, enviados, agora));
    digitacao.verDeNovo(precos);
    digitacao.tirar(enviados.filter(({ lancamentoId }) => !agora.has(lancamentoId)).map(({ lancamentoId }) => lancamentoId));
    setVez(vez + 1);
    const primeiro = enviados.find(({ lancamentoId, precoCentavos, vistoCentavos = null }) => trocou(precos, lancamentoId, vistoCentavos) && precos.get(lancamentoId) !== precoCentavos);
    // O que foi anulado já saiu da lista: não há linha onde avisar.
    const naLinha = primeiro && enviados.every(({ lancamentoId }) => agora.has(lancamentoId));
    setMensagem({ texto, id: naLinha ? primeiro.lancamentoId : undefined });
    setFocar(naLinha ? { em: 'campo', id: primeiro.lancamentoId } : { em: 'mensagem' });
  }

  const avisoGeral = mensagem && !mensagem.id && (
    <p ref={daMensagem} role="alert" tabIndex={-1} className={styles.mensagem}>
      {mensagem.texto}
    </p>
  );
  if (emOrdem.length === 0) {
    // Salvou os 200 que cabiam, e o sinal caiu antes de vir o resto.
    const resto = `Ainda há ${quantos(semPreco, 'lançamento sem preço', 'lançamentos sem preço')}. A lista mostra o que falta quando atualizar.`;
    const nenhum = semPreco > 0 ? resto : 'Todos os lançamentos têm preço.';
    return (
      <div className={styles.tela}>
        {avisoGeral}
        <p>{lista.data === null ? nenhum : 'Nada lançado neste dia.'}</p>
      </div>
    );
  }
  return (
    <>
      <div {...toque} className={styles.tela}>
        {avisoGeral}
        <div className={styles.dados}>
          <p>{semPreco === 0 ? 'Nenhum lançamento sem preço' : quantos(semPreco, 'lançamento sem preço', 'lançamentos sem preço')}</p>
          {lista.temMais && <p>Mostrando os 200 mais novos.</p>}
        </div>
        {lista.fornecedores.map((fornecedor) => (
          <DoFornecedor key={fornecedor.id} fornecedor={fornecedor} linhas={fornecedor.lancamentos.map(({ id }) => linhas.get(id)!)}>
            {fornecedor.lancamentos.map(({ id, precoCentavos }) => (
              <LinhaDoPreco
                key={id}
                linha={linhas.get(id)!}
                fornecedor={fornecedor.nome}
                mensagem={mensagem?.id === id ? mensagem.texto : undefined}
                reclamar={reclamados.has(id)}
                campo={(el) => {
                  if (!el) return;
                  campos.current.set(id, el);
                  return () => void campos.current.delete(id);
                }}
                onTocar={() => setPresa(lista)}
                onDigitar={(texto) => digitacao.digitar(id, texto, precoCentavos)}
                onSair={() => digitacao.aoSair(id, linhas.get(id)!)}
              />
            ))}
          </DoFornecedor>
        ))}
      </div>
      <AcaoDaTela>
        <Salvar
          key={vez}
          lista={lista}
          linhas={emOrdem}
          conferir={conferir}
          buscar={buscar}
          esquecer={(enviados) => digitacao.esquecer(new Map(enviados.map(({ lancamentoId, precoCentavos }) => [lancamentoId, precoCentavos])))}
          aoSalvar={aoSalvar}
          aoMudar={aoMudar}
        />
      </AcaoDaTela>
    </>
  );
}

type Qual = 'sem-preco' | 'hoje' | 'dia';
const SEM_PRECO: { qual: Qual; dia: string } = { qual: 'sem-preco', dia: '' };

export default function PrecosDaCompra() {
  const [guardado, guardar] = useMemoria('compras-mostradas', SEM_PRECO);
  // "Hoje" é o dia de quando foi escolhido ou de quando a tela abriu: à meia-noite, a lista não troca sozinha.
  const [{ qual, dia, conferido }, setMostrar] = useState(() => ({ ...guardado, ...(guardado.qual === 'hoje' && { dia: hojeEmSaoPaulo() }), conferido: guardado.qual !== 'hoje' }));
  const client = useQueryClient();
  const mostrado = qual === 'sem-preco' ? '' : dia;
  const consulta = useCompras(mostrado);
  const { data } = consulta;

  function mostrar(novo: { qual: Qual; dia: string }) {
    setMostrar({ ...novo, conferido: novo.qual !== 'hoje' });
    guardar(novo);
  }
  // Na primeira resposta, vale o "hoje" do servidor: o relógio do aparelho pode estar errado.
  if (qual !== 'sem-preco' && data?.data && (!conferido || data.data !== dia)) setMostrar({ qual, dia: conferido ? data.data : data.hoje, conferido: true });

  function buscar(salvos: PrecoDaCompra[]) {
    client.setQueryData<Compras>([...COMPRAS, mostrado], (atual) => atual && comSalvos(atual, salvos));
    return consulta.refetch();
  }

  const hoje = data?.hoje ?? hojeEmSaoPaulo();
  return (
    <div className={styles.tela}>
      <Selecao
        rotulo="Mostrar"
        name="mostrar"
        value={qual}
        onChange={(event) => {
          const nova = event.target.value as Qual;
          mostrar({ qual: nova, dia: nova === 'sem-preco' ? '' : hojeEmSaoPaulo() });
        }}
      >
        <option value="sem-preco">Sem preço</option>
        <option value="hoje">Hoje</option>
        <option value="dia">Escolher o dia</option>
      </Selecao>
      {/* Sem poder ficar vazio: apagar a data não é escolher outro dia. */}
      {qual === 'dia' && <Campo rotulo="Dia da coleta" name="data" type="date" max={hoje} value={dia} onChange={(event) => event.target.value && mostrar({ qual, dia: event.target.value })} />}
      <Consulta key={`${qual} ${dia}`} consulta={consulta}>
        {(compras) => <Lista daConsulta={compras} buscar={buscar} />}
      </Consulta>
    </div>
  );
}

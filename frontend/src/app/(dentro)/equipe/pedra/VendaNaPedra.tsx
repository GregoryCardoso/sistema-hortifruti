'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import CampoDeDinheiro from '@/components/CampoDeDinheiro';
import Button from '@/components/ui/Button';
import Formulario from '@/components/ui/Formulario';
import Marcar from '@/components/ui/Marcar';
import { nomeDoProduto } from '@/lib/coleta';
import { podeTerGravado } from '@/lib/contaDoFornecedor';
import { ERROS_DO_PRECO, mostrarPreco, reais } from '@/lib/dinheiro';
import { FalhaParcial, useGravacao } from '@/lib/envio';
import { segundosDesde } from '@/lib/fila';
import { useAviso, useMemoria } from '@/lib/memoria';
import {
  contaDaVenda, corpoDaVenda, DIA_DA_PEDRA, enviarVenda, FORMAS, mesmaVenda, MUDA_COM_VENDA, tocarNaForma, totalDosItens, useVendaAberta, useVendasDoDia, type ItemDaVenda, type Modo,
} from '@/lib/pedra';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
import { reverSessao, useQuemEntrou } from '@/lib/sessao';
import { PEDRA, PRODUTO_DA_PEDRA, VENDAS_DA_PEDRA } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import { ApiRequestError, semResposta } from '@/services/api';
import type { Metodo, Usuario } from '@/types/api';
import { SECUNDARIA } from '../notas/PartesDaNota';
import ComoRecebeu, { jaSomam, naoBate, SEM_VALOR } from './ComoRecebeu';
import LinhaReservada from './LinhaReservada';
import styles from './Pedra.module.css';

const MODOS: [Modo, string][] = [['total', 'Só o total'], ['itens', 'Com itens']];
const SEM_ITENS = 'Adicione ao menos um produto.';
const SEM_TOTAL_DO_DIA = 'Total do dia indisponível.';
// Para guardar o lugar de um total que ainda vai mudar.
const TOTAL_GRANDE = 99_999_999;
const ERROS_DO_TOTAL = Object.values(ERROS_DO_PRECO);
type Campo = 'total' | Metodo;
const TODOS: ReadonlySet<Campo> = new Set<Campo>(['total', ...FORMAS]);
const NENHUM: ReadonlySet<Campo> = new Set();

const produtosDeFora = (quantos: number) =>
  quantos === 1 ? 'O produto de “Com itens” não entra nesta venda.' : `Os ${quantos} produtos de “Com itens” não entram nesta venda.`;

function Item({ item, onTirar }: { item: ItemDaVenda; onTirar: () => void }) {
  const { quantidade, precoCentavos } = item;
  return (
    <li className={styles.linha}>
      <span className={styles.nome}>{nomeDoProduto(item)}</span>
      <span>{`${mostrarQuantidade(quantidade)} x ${reais(precoCentavos)} = ${reais(subtotal(quantidade, precoCentavos))}`}</span>
      <Button variant="secundaria" className={styles.acao} aria-label={`Tirar ${nomeDoProduto(item)}`} onClick={onTirar}>
        Tirar
      </Button>
    </li>
  );
}

function VendidoHoje({ admin }: { admin: boolean }) {
  const { data, error } = useVendasDoDia('');
  const texto = (centavos: number) => `${admin ? 'Vendido na pedra hoje' : 'Você vendeu hoje'}: ${reais(centavos)}`;
  return <LinhaReservada texto={error ? SEM_TOTAL_DO_DIA : data ? texto(data.totais.totalCentavos) : ''} textos={[texto(TOTAL_GRANDE), SEM_TOTAL_DO_DIA]} />;
}

function FormularioDaVenda({ usuario }: { usuario: Usuario }) {
  const client = useQueryClient();
  const { avisar } = useAviso();
  const [, mudarDia] = useMemoria(DIA_DA_PEDRA, '');
  const { enviando, erro, limparErro, liberar, gravar } = useGravacao({ lista: VENDAS_DA_PEDRA, muda: MUDA_COM_VENDA });
  const { venda, mudar, recomecar, comecarEnvio, soltarEnvio, esquecer } = useVendaAberta();
  const { modo, itens } = venda;
  const formas = venda.formas[modo];
  const conta = contaDaVenda(venda);
  // Só reclama do valor depois de sair do campo. O que ficou errado antes de trocar de tela já aparece errado.
  const [reclamados, setReclamados] = useState(TODOS);
  // O que faltou ao salvar, ou por que o toque na forma não mudou nada. Sai na próxima mudança.
  const [faltou, setFaltou] = useState<{ itens?: string; formas?: string } | null>(null);
  const [porQue, setPorQue] = useState('');
  // Qual dos dois botões foi tocado.
  const [saindo, setSaindo] = useState(false);
  const toque = useToqueNaLinhaCerta();
  const campoTotal = useRef<HTMLInputElement>(null);
  const adicionar = useRef<HTMLAnchorElement>(null);
  const campoPix = useRef<HTMLInputElement>(null);
  const campoDinheiro = useRef<HTMLInputElement>(null);
  const campoCartao = useRef<HTMLInputElement>(null);
  const campos = { pix: campoPix, dinheiro: campoDinheiro, cartao: campoCartao };

  // O cursor já começa no lugar certo. A moldura põe o foco no título ao trocar de tela, e este vem depois.
  useEffect(() => {
    const espera = setTimeout(() => (campoTotal.current ?? adicionar.current)?.focus());
    return () => clearTimeout(espera);
  }, []);
  // Depois de salvar, os campos só aceitam o foco quando deixam de estar travados.
  const recomecou = useRef(false);
  useEffect(() => {
    if (enviando || !recomecou.current) return;
    recomecou.current = false;
    (campoTotal.current ?? adicionar.current)?.focus();
  }, [enviando]);

  function mexeu() {
    setFaltou(null);
    setPorQue('');
    limparErro();
  }
  const reclamar = (qual: Campo, sim: boolean) => setReclamados((atuais) => new Set(sim ? [...atuais, qual] : [...atuais].filter((outro) => outro !== qual)));
  const mudarFormas = (novas: Partial<Record<Metodo, string>>) => mudar({ formas: { ...venda.formas, [modo]: { ...formas, ...novas } } });

  function tocar(qual: Metodo) {
    mexeu();
    if (conta.erroDoTotal) {
      reclamar('total', true);
      return campoTotal.current?.focus();
    }
    // Um valor que não dá para ler contaria como zero.
    const errada = FORMAS.find((outra) => outra !== qual && conta.erros[outra]);
    if (errada) {
      reclamar(errada, true);
      return campos[errada].current?.focus();
    }
    if (!conta.total) return campos[qual].current?.focus();
    const novas = tocarNaForma(conta.total, conta.centavos, qual);
    if (!novas) return setPorQue(jaSomam(reais(conta.recebido - conta.centavos[qual])));
    reclamar(qual, false);
    mudarFormas(Object.fromEntries(FORMAS.map((uma) => [uma, novas[uma] > 0 ? mostrarPreco(novas[uma]) : ''])));
  }

  const diferenca = conta.falta > 0 ? `Falta ${reais(conta.falta)}` : conta.falta < 0 ? `Passou ${reais(-conta.falta)}` : null;

  // Ao salvar. Leva ao que falta e devolve `false`.
  function conferir(): boolean {
    mexeu();
    setReclamados(TODOS);
    const errada = FORMAS.find((qual) => conta.erros[qual]);
    if (conta.erroDoTotal) campoTotal.current?.focus();
    else if (modo === 'itens' && itens.length === 0) {
      setFaltou({ itens: SEM_ITENS });
      adicionar.current?.focus();
    } else if (errada) campos[errada].current?.focus();
    else if (!conta.recebido && !conta.total) {
      setFaltou({ formas: SEM_VALOR });
      (campoTotal.current ?? campoPix.current)?.focus();
    } else if (diferenca) {
      setFaltou({ formas: naoBate(diferenca) });
      campoPix.current?.focus();
    } else return true;
    return false;
  }

  async function enviar(): Promise<void> {
    const enviada = comecarEnvio();
    const { id, desde } = enviada;
    const buscarDeNovo = () => MUDA_COM_VENDA.forEach((queryKey) => void client.invalidateQueries({ queryKey }));
    try {
      const { venda: gravada, repetido } = await enviarVenda({ id, pessoaId: usuario.id, corpo: corpoDaVenda(enviada), haSegundos: segundosDesde(desde) });
      if (repetido && (gravada.anulacao || !mesmaVenda(gravada, enviada))) {
        // O primeiro envio tinha chegado, e a tela já tem outra coisa: só a pessoa sabe se é correção ou outra venda.
        soltarEnvio(id);
        buscarDeNovo();
        const ja = `A venda de ${reais(gravada.totalCentavos)}`;
        const texto = gravada.anulacao
          ? `${ja} já tinha sido salva e foi anulada. Se ainda vale, salve de novo.`
          : `${ja} já estava salva. Se esta é outra venda, salve de novo. Se era para corrigir, a primeira precisa ser anulada.`;
        throw new FalhaParcial({ code: 'VENDA_JA_SALVA', message: texto }, texto);
      }
      esquecer(enviada);
    } catch (err) {
      if (err instanceof FalhaParcial || !(err instanceof ApiRequestError)) throw err;
      if (err.code === 'OUTRA_PESSOA') reverSessao(client);
      else if (podeTerGravado(err)) {
        buscarDeNovo();
        const { code, status } = err;
        const semSinal = semResposta(err) ? 'Sem resposta do sistema.' : 'Algo deu errado.';
        throw new FalhaParcial(
          { code, status, message: `${semSinal} Toque de novo em salvar: a venda não entra duas vezes.` },
          `${semSinal} A venda de ${reais(contaDaVenda(enviada).recebido)} pode ter sido salva. Confira em Vendas do dia.`
        );
      }
      // O `id` é de outra pessoa, ou passou do prazo: nada foi gravado, e o próximo toque é um envio novo.
      if (err.code === 'ID_JA_USADO' || err.field === 'haSegundos') soltarEnvio(id);
      throw err;
    }
  }

  function salvar(eSair: boolean) {
    if (enviando || !conferir()) return;
    setSaindo(eSair);
    const valor = reais(conta.recebido);
    const aviso = `Venda salva: ${valor}.`;
    const comum = { acao: enviar, sujeito: `A venda de ${valor}`, feito: 'salva' };
    if (eSair) {
      // A lista abre em hoje, onde está a venda.
      void gravar({ ...comum, aviso: () => { mudarDia(''); return aviso; } });
    } else {
      void gravar({
        ...comum,
        mostrar: () => {
          recomecar();
          setReclamados(NENHUM);
          avisar({ texto: aviso, tela: PEDRA });
          recomecou.current = true;
          liberar();
        },
      });
    }
  }

  const errados = new Set(FORMAS.filter((qual) => conta.erros[qual] && reclamados.has(qual)));
  const [primeiroErrado] = errados;
  return (
    <Formulario
      erro={erro?.message}
      botao="Salvar e nova venda"
      botaoPreso
      enviando={enviando}
      onEnviar={() => salvar(false)}
      outraAcao={{ botao: 'Salvar', enviando: enviando && saindo, onEnviar: () => salvar(true) }}
    >
      <div className={styles.tela}>
        <div role="radiogroup" aria-label="Como lançar" className={styles.modos}>
          {MODOS.map(([qual, nome]) => (
            <Marcar key={qual} type="radio" name="modo" rotulo={nome} checked={modo === qual} onChange={() => { mudar({ modo: qual }); mexeu(); }} />
          ))}
        </div>
        {modo === 'total' ? (
          <>
            {itens.length > 0 && <p>{produtosDeFora(itens.length)}</p>}
            <CampoDeDinheiro
              ref={campoTotal}
              rotulo="Total da venda, em R$"
              name="total"
              linha={{ texto: '' }}
              linhas={[]}
              erros={ERROS_DO_TOTAL}
              erro={reclamados.has('total') ? conta.erroDoTotal : undefined}
              value={venda.total}
              onChange={(event) => {
                mudar({ total: event.target.value });
                reclamar('total', false);
                mexeu();
              }}
              onBlur={() => {
                if (conta.erroDoTotal) reclamar('total', true);
                else if (conta.total !== null) mudar({ total: mostrarPreco(conta.total) });
              }}
            />
          </>
        ) : (
          <div className={styles.secao}>
            {/* Ao tirar um, o de baixo sobe: o segundo toque não tira outro. */}
            <div {...toque} className={styles.secao}>
              <ul aria-label="Produtos desta venda" className={styles.linhas}>
                {itens.map((item) => (
                  <Item
                    key={item.chave}
                    item={item}
                    onTirar={() => {
                      mudar({ itens: itens.filter(({ chave }) => chave !== item.chave) });
                      mexeu();
                      // O botão tocado some.
                      adicionar.current?.focus({ preventScroll: true });
                    }}
                  />
                ))}
              </ul>
              <Link ref={adicionar} href={PRODUTO_DA_PEDRA} prefetch={false} className={SECUNDARIA}>
                + Adicionar produto
              </Link>
            </div>
            <LinhaReservada texto={`Total ${reais(totalDosItens(itens))}`} erro={faltou?.itens} textos={[`Total ${reais(TOTAL_GRANDE)}`]} erros={[SEM_ITENS]} />
          </div>
        )}
        <ComoRecebeu
          textos={formas}
          errados={errados}
          linha={porQue || diferenca || (conta.recebido > 0 ? `Certo: ${reais(conta.recebido)}` : '')}
          erro={(primeiroErrado && conta.erros[primeiroErrado]) || faltou?.formas}
          campos={campos}
          onTocar={tocar}
          onDigitar={(qual, texto) => {
            mudarFormas({ [qual]: texto });
            reclamar(qual, false);
            mexeu();
          }}
          onSair={(qual) => {
            if (conta.erros[qual]) reclamar(qual, true);
            else if (formas[qual].trim() !== '') mudarFormas({ [qual]: mostrarPreco(conta.centavos[qual]) });
          }}
        />
        <Link href={VENDAS_DA_PEDRA} prefetch={false} className={SECUNDARIA}>
          Ver vendas do dia
        </Link>
        <VendidoHoje admin={usuario.papel === 'admin'} />
      </div>
    </Formulario>
  );
}

export default function VendaNaPedra() {
  const { usuario } = useQuemEntrou();
  return usuario ? <FormularioDaVenda key={usuario.id} usuario={usuario} /> : null;
}

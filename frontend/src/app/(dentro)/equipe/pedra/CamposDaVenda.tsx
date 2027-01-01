import Link from 'next/link';
import { useMemo, useRef, useState, type RefObject } from 'react';
import CampoDeDinheiro from '@/components/CampoDeDinheiro';
import Button from '@/components/ui/Button';
import Marcar from '@/components/ui/Marcar';
import { nomeDoProduto } from '@/lib/coleta';
import { ERROS_DO_PRECO, mostrarPreco, reais } from '@/lib/dinheiro';
import { contaDaVenda, FORMAS, tocarNaForma, totalDosItens, type ItemDaVenda, type Modo, type VendaAberta } from '@/lib/pedra';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { Metodo } from '@/types/api';
import { SECUNDARIA } from '../notas/PartesDaNota';
import ComoRecebeu, { jaSomam, naoBate, SEM_VALOR } from './ComoRecebeu';
import LinhaReservada from './LinhaReservada';
import styles from './Pedra.module.css';

const MODOS: [Modo, string][] = [['total', 'Só o total'], ['itens', 'Com itens']];
const SEM_ITENS = 'Adicione ao menos um produto.';
// Para guardar o lugar de um total que ainda vai mudar.
export const TOTAL_GRANDE = 99_999_999;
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

// O que se preenche em uma venda, ao lançar e ao corrigir: o modo, o total ou os produtos, e como recebeu.
// `aoMexer` avisa a cada mudança: o erro do envio e o que a tela dizia antes precisam sair.
export function useCamposDaVenda(venda: VendaAberta, mudar: (parte: Partial<VendaAberta>) => void, aoMexer: () => void) {
  const { modo, itens } = venda;
  const formas = venda.formas[modo];
  const conta = contaDaVenda(venda);
  // Só reclama do valor depois de sair do campo. O que ficou errado antes de trocar de tela já aparece errado.
  const [reclamados, setReclamados] = useState(TODOS);
  // O que faltou ao salvar, ou por que o toque na forma não mudou nada. Sai na próxima mudança.
  const [faltou, setFaltou] = useState<{ itens?: string; formas?: string } | null>(null);
  const [porQue, setPorQue] = useState('');
  const total = useRef<HTMLInputElement>(null);
  const adicionar = useRef<HTMLAnchorElement>(null);
  const pix = useRef<HTMLInputElement>(null);
  const dinheiro = useRef<HTMLInputElement>(null);
  const cartao = useRef<HTMLInputElement>(null);
  const campos = useMemo(() => ({ total, adicionar, pix, dinheiro, cartao }), []);

  function mexeu() {
    setFaltou(null);
    setPorQue('');
    aoMexer();
  }
  const reclamar = (qual: Campo, sim: boolean) => setReclamados((atuais) => new Set(sim ? [...atuais, qual] : [...atuais].filter((outro) => outro !== qual)));
  const mudarFormas = (novas: Partial<Record<Metodo, string>>) => mudar({ formas: { ...venda.formas, [modo]: { ...formas, ...novas } } });

  function tocar(qual: Metodo) {
    mexeu();
    if (conta.erroDoTotal) {
      reclamar('total', true);
      return campos.total.current?.focus();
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
    if (conta.erroDoTotal) campos.total.current?.focus();
    else if (modo === 'itens' && itens.length === 0) {
      setFaltou({ itens: SEM_ITENS });
      campos.adicionar.current?.focus();
    } else if (errada) campos[errada].current?.focus();
    else if (!conta.recebido && !conta.total) {
      setFaltou({ formas: SEM_VALOR });
      (campos.total.current ?? campos.pix.current)?.focus();
    } else if (diferenca) {
      setFaltou({ formas: naoBate(diferenca) });
      campos.pix.current?.focus();
    } else return true;
    return false;
  }

  const errados = new Set(FORMAS.filter((qual) => conta.erros[qual] && reclamados.has(qual)));
  const [primeiroErrado] = errados;
  return {
    campos, venda, mudar, conta, conferir, mexeu, reclamar, mudarFormas, tocar, reclamados, faltou, porQue, diferenca, errados, primeiroErrado,
    recomecar: () => setReclamados(NENHUM),
  };
}

type Edicao = ReturnType<typeof useCamposDaVenda>;
type Props = {
  edicao: Omit<Edicao, 'campos'>;
  // A tela de adicionar produto.
  adicionarEm: string;
  // Na linha de "Como recebeu", quando não há conta para mostrar.
  linhaLivre?: string;
} & Record<'total' | Metodo, RefObject<HTMLInputElement | null>> & { adicionar: RefObject<HTMLAnchorElement | null> };

export default function CamposDaVenda({ edicao, adicionarEm, linhaLivre = '', total, adicionar, pix, dinheiro, cartao }: Props) {
  const { venda, mudar, conta, mexeu, reclamar, mudarFormas, tocar, reclamados, faltou, porQue, diferenca, errados, primeiroErrado } = edicao;
  const { modo, itens } = venda;
  const formas = venda.formas[modo];
  const toque = useToqueNaLinhaCerta();
  return (
    <>
      <div role="radiogroup" aria-label="Como lançar" className={styles.modos}>
        {MODOS.map(([qual, nome]) => (
          <Marcar key={qual} type="radio" name="modo" rotulo={nome} checked={modo === qual} onChange={() => { mudar({ modo: qual }); mexeu(); }} />
        ))}
      </div>
      {modo === 'total' ? (
        <>
          {itens.length > 0 && <p>{produtosDeFora(itens.length)}</p>}
          <CampoDeDinheiro
            ref={total}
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
            <Link ref={adicionar} href={adicionarEm} prefetch={false} className={SECUNDARIA}>
              + Adicionar produto
            </Link>
          </div>
          <LinhaReservada texto={`Total ${reais(totalDosItens(itens))}`} erro={faltou?.itens} textos={[`Total ${reais(TOTAL_GRANDE)}`]} erros={[SEM_ITENS]} />
        </div>
      )}
      <ComoRecebeu
        textos={formas}
        errados={errados}
        linha={porQue || diferenca || (conta.recebido > 0 ? `Certo: ${reais(conta.recebido)}` : linhaLivre)}
        erro={(primeiroErrado && conta.erros[primeiroErrado]) || faltou?.formas}
        campos={{ pix, dinheiro, cartao }}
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
    </>
  );
}

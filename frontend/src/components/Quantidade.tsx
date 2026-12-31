'use client';

import { Minus, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import { erroDaQuantidade, lerQuantidade, mostrarQuantidade, quantidadeErrada, somarQuantidade } from '@/lib/quantidade';
import styles from './Quantidade.module.css';

const ERRADA = 'data-quantidade-errada';

// Se há quantidade errada na tela, leva até ela e devolve `true`: o pedido não pode seguir com a quantidade anterior.
export function irParaQuantidadeErrada(): boolean {
  const campo = document.querySelector<HTMLInputElement>(`[${ERRADA}]`);
  campo?.focus();
  campo?.scrollIntoView?.({ block: 'center' });
  return campo !== null;
}

type Props = {
  // "Tomate italiano, Caixa", para o leitor de tela.
  nome: string;
  aceitaFracao: boolean;
  // Zero é uma resposta, e não tirar: − para em zero, e `onMudar` nunca recebe `null`.
  aceitaZero?: boolean;
  // Vazio: o produto ainda não está no pedido.
  valor?: number;
  // `null` tira do pedido.
  onMudar: (quantidade: number | null) => void;
  // O texto errado que ficou de antes, e o aviso de que ele mudou. Quem chama guarda, se este campo pode sair da tela.
  errado?: string;
  onErrado?: (texto: string | null) => void;
};

// Botões − e + com o campo no meio. Enquanto o texto está errado, quem chama continua com a última quantidade certa.
export default function Quantidade({ nome, aceitaFracao, aceitaZero = false, valor, onMudar, errado, onErrado }: Props) {
  const id = useId();
  // O que está sendo digitado. Sem isso, mostra o `valor`.
  const [digitado, setDigitado] = useState<string | null>(errado ?? null);
  const [saiu, setSaiu] = useState(errado !== undefined);
  const texto = digitado ?? (valor === undefined ? '' : mostrarQuantidade(valor));
  const vazio = texto.trim() === '';
  const errada = quantidadeErrada(texto, aceitaFracao, valor, aceitaZero);
  // Só reclama depois de sair do campo: "0," é o começo de "0,5".
  const mostrarErro = errada && (saiu || digitado === null);

  // O aviso empurra o que vem abaixo. Se surgisse no meio do toque em "Salvar" ou "Tirar", o botão sairia de baixo do dedo e o toque se perderia.
  const reclamar = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reclamar.current), []);

  function digitar(novo: string) {
    clearTimeout(reclamar.current);
    setDigitado(novo);
    onErrado?.(quantidadeErrada(novo, aceitaFracao, valor, aceitaZero) ? novo : null);
    const quantidade = lerQuantidade(novo, aceitaFracao, aceitaZero);
    if (quantidade !== null) {
      setSaiu(false);
      if (quantidade !== valor) onMudar(quantidade);
    }
  }

  function somar(passo: 1 | -1) {
    clearTimeout(reclamar.current);
    setDigitado(null);
    setSaiu(false);
    onErrado?.(null);
    const atual = vazio ? 0 : (valor ?? 0);
    if (passo === 1 || valor !== undefined) onMudar(somarQuantidade(atual, passo) ?? (aceitaZero ? 0 : null));
  }

  return (
    <div>
      <div className={styles.linha}>
        <button type="button" className={styles.botao} aria-label={`Diminuir ${nome}`} aria-disabled={valor === undefined || (aceitaZero && valor === 0) || undefined} onClick={() => somar(-1)}>
          <Minus aria-hidden="true" />
        </button>
        <input
          className={styles.campo}
          aria-label={`Quantidade de ${nome}`}
          aria-invalid={mostrarErro || undefined}
          aria-describedby={mostrarErro ? id : undefined}
          {...{ [ERRADA]: errada || undefined }}
          type="text"
          inputMode={aceitaFracao ? 'decimal' : 'numeric'}
          autoComplete="off"
          maxLength={12}
          value={texto}
          onChange={(event) => digitar(event.target.value)}
          onBlur={() => {
            if (errada) reclamar.current = setTimeout(() => setSaiu(true));
            else setDigitado(null);
          }}
        />
        <button type="button" className={styles.botao} aria-label={`Aumentar ${nome}`} onClick={() => somar(1)}>
          <Plus aria-hidden="true" />
        </button>
      </div>
      {mostrarErro && <ErroDoCampo id={id}>{erroDaQuantidade(aceitaFracao, aceitaZero)}</ErroDoCampo>}
    </div>
  );
}

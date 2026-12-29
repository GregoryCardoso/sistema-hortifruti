'use client';

import { useId, useRef } from 'react';
import Button from '@/components/ui/Button';
import styles from './Confirmacao.module.css';

type Props = {
  gatilho: string;
  variante?: 'principal' | 'secundaria';
  pergunta: string;
  explicacao: string;
  acao: string;
  enviando: boolean;
  erro?: string;
  // `false` não abre a pergunta: falta algo na tela.
  onAbrir?: () => boolean | void;
  onFechar?: () => void;
  onConfirmar: () => void;
};

// O botão que abre e a pergunta. O `<dialog>` do navegador prende o foco e fecha com Esc e com o voltar do Android.
// Se a ação falhar, a pergunta continua aberta com o erro. Se der certo, quem chama troca de tela.
export default function Confirmacao({ gatilho, variante = 'secundaria', pergunta, explicacao, acao, enviando, erro, onAbrir, onFechar, onConfirmar }: Props) {
  const id = useId();
  const dialogo = useRef<HTMLDialogElement>(null);
  const abridor = useRef<HTMLButtonElement>(null);
  const voltar = useRef<HTMLButtonElement>(null);

  function abrir() {
    if (onAbrir?.() === false) return;
    dialogo.current?.showModal();
    // O navegador começaria pela ação. Um Enter a mais não pode confirmar.
    voltar.current?.focus();
  }

  return (
    <>
      <Button ref={abridor} variant={variante} onClick={abrir}>
        {gatilho}
      </Button>
      <dialog
        ref={dialogo}
        className={styles.dialogo}
        aria-labelledby={`${id}-pergunta`}
        aria-describedby={`${id}-explicacao`}
        onCancel={(event) => enviando && event.preventDefault()}
        // O Safari não devolve o foco, porque lá o toque não foca o botão.
        onClose={() => {
          abridor.current?.focus();
          onFechar?.();
        }}
      >
        <h2 id={`${id}-pergunta`} className={styles.pergunta}>
          {pergunta}
        </h2>
        <p id={`${id}-explicacao`} className={styles.explicacao}>
          {explicacao}
        </p>
        {erro && (
          <p role="alert" className={styles.erro}>
            {erro}
          </p>
        )}
        <Button loading={enviando} onClick={onConfirmar}>
          {acao}
        </Button>
        <Button ref={voltar} variant="secundaria" onClick={() => !enviando && dialogo.current?.close()}>
          Voltar
        </Button>
      </dialog>
    </>
  );
}

import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Marcar from '@/components/ui/Marcar';
import type { ApiRequestError } from '@/services/api';
import styles from './EscolherMotivo.module.css';

const OUTRO = 'outro';

// O motivo de anular ou cancelar: um dos prontos ou escrito. `erro` é o do envio; o que é do campo aparece nele, e não no fim do formulário.
// `opcional`: nada marcado é aceito e vira texto vazio, e tocar no marcado desmarca. `inicial` é o que já estava gravado, ao corrigir: fora dos `prontos`, vai escrito.
export function useMotivo(erro: ApiRequestError | null, limparErro: () => void, { opcional = false, inicial = null, prontos = [] }: { opcional?: boolean; inicial?: string | null; prontos?: readonly string[] } = {}) {
  const [escolhido, setEscolhido] = useState(inicial && !prontos.includes(inicial) ? OUTRO : inicial);
  const [escrito, setEscrito] = useState(escolhido === OUTRO ? (inicial ?? '') : '');
  const [conferiu, setConferiu] = useState(false);
  const grupo = useRef<HTMLFieldSetElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const doCampo = escolhido === OUTRO && erro?.field === 'motivo' ? erro.message : undefined;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'motivo') campo.current?.focus();
  }, [erro]);

  function escolher(motivo: string | null) {
    setEscolhido(motivo);
    setConferiu(false);
    limparErro();
  }

  // Ao enviar. Sem escolha, leva ao grupo e devolve `null`. O escrito vazio quem recusa é a API.
  function conferir(): string | null {
    setConferiu(true);
    if (escolhido === null && opcional) return '';
    if (escolhido === null) grupo.current?.focus();
    return escolhido === OUTRO ? escrito : escolhido;
  }

  return { escolha: { opcional, escolhido, escolher, escrito, setEscrito, semMotivo: !opcional && conferiu && escolhido === null, doCampo }, grupo, campo, conferir };
}

type Props = {
  titulo?: string;
  prontos: readonly string[];
  escolha: ReturnType<typeof useMotivo>['escolha'];
  grupo: RefObject<HTMLFieldSetElement | null>;
  campo: RefObject<HTMLInputElement | null>;
};

export default function EscolherMotivo({ titulo = 'Motivo', prontos, escolha: { opcional, escolhido, escolher, escrito, setEscrito, semMotivo, doCampo }, grupo, campo }: Props) {
  const id = useId();
  // O toque no marcado não dispara `onChange`.
  const opcao = (motivo: string) => ({ checked: escolhido === motivo, onChange: () => escolher(motivo), onClick: () => opcional && escolhido === motivo && escolher(null) });
  return (
    <fieldset ref={grupo} tabIndex={-1} className={styles.grupo} aria-describedby={semMotivo ? id : undefined}>
      <legend>{titulo}</legend>
      <div>
        {prontos.map((motivo) => (
          <Marcar key={motivo} type="radio" name="motivo" rotulo={motivo} {...opcao(motivo)} />
        ))}
        <Marcar type="radio" name="motivo" rotulo="Outro motivo" {...opcao(OUTRO)} />
      </div>
      {escolhido === OUTRO && (
        <Campo ref={campo} rotulo="Escreva o motivo" name="escrito" autoComplete="off" maxLength={200} value={escrito} onChange={(event) => setEscrito(event.target.value)} erro={doCampo} />
      )}
      {semMotivo && <ErroDoCampo id={id}>Escolha o motivo.</ErroDoCampo>}
    </fieldset>
  );
}

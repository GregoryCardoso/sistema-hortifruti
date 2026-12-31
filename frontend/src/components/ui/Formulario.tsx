import { useEffect, useId, useRef, type ReactNode, type SubmitEventHandler } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Button from './Button';
import styles from './Formulario.module.css';

type Props = {
  className?: string;
  // Erro que não é de um campo. `saida` é o que a pessoa pode fazer a respeito, além de enviar de novo.
  erro?: string;
  saida?: ReactNode;
  botao: string;
  // Sempre à vista, logo acima do menu. Só em telas da moldura.
  botaoPreso?: boolean;
  // Enquanto envia, os campos não mudam: o que fosse digitado se perderia.
  enviando: boolean;
  // Ainda não dá para enviar, mas os campos continuam livres.
  esperando?: boolean;
  // Outra ação da tela está em andamento: nada aqui responde.
  travado?: boolean;
  onEnviar: () => void;
  // Um segundo botão, antes do principal. `enviando` diz que foi ele o tocado: só o tocado mostra carregando, e os dois ficam travados.
  outraAcao?: { botao: string; enviando: boolean; onEnviar: () => void };
  rodape?: ReactNode;
  children: ReactNode;
};

export default function Formulario({
  className = '', erro, saida, botao, botaoPreso = false, enviando, esperando = false, travado = false, onEnviar, outraAcao, rodape, children,
}: Props) {
  const campos = useRef<HTMLDivElement>(null);
  const id = useId();
  const enviar = useRef<HTMLButtonElement>(null);
  const alerta = useRef<HTMLParagraphElement>(null);
  const origem = useRef<HTMLElement | null>(null);

  // Quem envia com Enter está em um campo, que `inert` tira do foco. O foco espera no botão e volta se falhar.
  // Se o erro é de um campo, quem chama põe o foco nele logo depois.
  useEffect(() => {
    if (!origem.current) return;
    if (enviando) {
      enviar.current?.focus();
    } else {
      if (document.activeElement === enviar.current) origem.current.focus();
      origem.current = null;
    }
  }, [enviando]);

  // Com o botão preso, o erro pode estar fora da tela, no fim da página.
  useEffect(() => {
    if (botaoPreso && erro && !enviando) alerta.current?.scrollIntoView?.({ block: 'nearest' });
  }, [botaoPreso, erro, enviando]);

  const aoEnviar: SubmitEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();
    const { activeElement } = document;
    origem.current = activeElement instanceof HTMLElement && campos.current?.contains(activeElement) ? activeElement : null;
    onEnviar();
  };

  const pelaOutra = enviando && outraAcao?.enviando === true;
  const principal = (
    <Button ref={enviar} type="submit" form={id} loading={(enviando || esperando) && !pelaOutra} disabled={pelaOutra}>
      {botao}
    </Button>
  );
  const enviarBotao = outraAcao ? (
    <div className={styles.duas}>
      <Button variant="secundaria" loading={pelaOutra} disabled={enviando && !pelaOutra} onClick={outraAcao.onEnviar}>
        {outraAcao.botao}
      </Button>
      {principal}
    </div>
  ) : (
    principal
  );
  return (
    <form id={id} className={`${styles.formulario} ${className}`} noValidate inert={travado} onSubmit={aoEnviar}>
      <div ref={campos} className={styles.campos} inert={enviando}>
        {children}
      </div>
      <div className={styles.acao}>
        {erro && (
          <p ref={alerta} role="alert" className={styles.erro}>
            {erro}
          </p>
        )}
        {erro && saida}
        {botaoPreso ? <AcaoDaTela>{enviarBotao}</AcaoDaTela> : enviarBotao}
        {rodape}
      </div>
    </form>
  );
}
